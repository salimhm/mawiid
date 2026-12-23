import { afterAll, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import type { RedisClient } from 'bun';
import type { Static } from 'elysia';
import type { create_database_client } from '@db/client.db';
import { lib_error } from '@lib/error.lib';
import { service_room_route } from '@module/main/participants/room-route.service';
import type { dto_transcript } from '@module/main/transcript/transcript.dto';
import { service_transcript } from '@module/main/transcript/transcript.service';

const find_route = spyOn(service_room_route, 'find');
const migrate = spyOn(service_transcript, 'migrate').mockResolvedValue(undefined);

const room_uid = '00000000-0000-4000-8000-000000000001';
const token = 'internal-test-token-at-least-32-characters';

const body: Static<typeof dto_transcript.internal.body> = {
  room_uid,
  segments: [
    {
      transcript_segment_id: 'SG_1',
      user_id: 7,
      transcript_language: 'fr-FR',
      transcript_text: ' Bonjour à tous. ',
      transcript_started_ms: 1200,
      transcript_ended_ms: 2400,
      translations: [
        { translation_language: 'en-US', translation_text: 'Hello everyone.' },
        { translation_language: 'ar-SA', translation_text: 'مرحبا بالجميع.' },
      ],
    },
  ],
};

function create_fixture() {
  const transcript = { upsert: mock(async () => ({ transcript_id: 11 })) };
  const translation = { upsert: mock(async () => ({ translation_id: 1 })) };
  const audit = { findFirst: mock(async () => null), create: mock(async (_args: { data: Record<string, unknown> }) => ({})) };
  const vault = {
    audit,
    room: {
      findFirst: mock(
        async (): Promise<{ room_id: number; room_status: string; room_closed_at: Date | null } | null> => ({
          room_id: 4,
          room_status: 'live',
          room_closed_at: null,
        }),
      ),
    },
    $transaction: mock(async (run: (transaction: unknown) => Promise<void>) => await run({ transcript, translation })),
  };
  const database = {} as ReturnType<typeof create_database_client>;
  find_route.mockResolvedValue(vault as unknown as Awaited<ReturnType<typeof service_room_route.find>>);
  const send = mock(async (command: string, _args: string[]): Promise<unknown> => (command === 'XADD' ? '1-0' : 1));
  return { database, redis: { send } as unknown as RedisClient, send, transcript, translation, vault };
}

describe('service_transcript.internal', () => {
  beforeEach(() => {
    find_route.mockClear();
    migrate.mockClear();
    process.env.INTERNAL_SERVICE_TOKEN = token;
  });

  afterAll(() => {
    find_route.mockRestore();
    migrate.mockRestore();
  });

  test('saves each segment once with its translations', async () => {
    const fixture = create_fixture();

    const result = await service_transcript.internal(body, `Bearer ${token}`, fixture.database, fixture.redis);

    expect(result).toEqual({ data: { saved: 1 } });
    expect(fixture.transcript.upsert).toHaveBeenCalledWith({
      where: { room_id_transcript_segment_id: { room_id: 4, transcript_segment_id: 'SG_1' } },
      create: {
        room_id: 4,
        user_id: 7,
        transcript_segment_id: 'SG_1',
        transcript_language: 'fr-FR',
        transcript_text: 'Bonjour à tous.',
        transcript_started_ms: 1200,
        transcript_ended_ms: 2400,
        transcript_confidence: null,
      },
      update: {},
    });
    expect(fixture.translation.upsert).toHaveBeenCalledTimes(2);
    expect(fixture.translation.upsert).toHaveBeenCalledWith({
      where: { transcript_id_translation_language: { transcript_id: 11, translation_language: 'en-US' } },
      create: { transcript_id: 11, translation_language: 'en-US', translation_text: 'Hello everyone.' },
      update: {},
    });
  });

  test('refuses callers without the internal token', async () => {
    const fixture = create_fixture();

    for (const authorization of [undefined, 'Bearer wrong', `Basic ${token}`, token]) {
      await expect(
        service_transcript.internal(body, authorization, fixture.database, fixture.redis),
      ).rejects.toBe(lib_error.unauthorized);
    }
    delete process.env.INTERNAL_SERVICE_TOKEN;
    await expect(
      service_transcript.internal(body, `Bearer ${token}`, fixture.database, fixture.redis),
    ).rejects.toBe(lib_error.unauthorized);
    expect(fixture.vault.$transaction).not.toHaveBeenCalled();
  });

  test('refuses deleted rooms', async () => {
    const fixture = create_fixture();
    fixture.vault.room.findFirst.mockResolvedValue(null);

    await expect(
      service_transcript.internal(body, `Bearer ${token}`, fixture.database, fixture.redis),
    ).rejects.toBe(lib_error.room_not_found);
  });

  test('migrates vaults created before the transcript table, then saves', async () => {
    const missing = [
      Object.assign(new Error('The table `main.transcript` does not exist'), { code: 'P2021' }),
      Object.assign(new Error('SQLITE_ERROR: no such table: main.transcript'), { code: 'P2039' }),
    ];
    for (const error of missing) {
      const fixture = create_fixture();
      migrate.mockClear();
      fixture.transcript.upsert.mockRejectedValueOnce(error);

      const result = await service_transcript.internal(body, `Bearer ${token}`, fixture.database, fixture.redis);

      expect(result).toEqual({ data: { saved: 1 } });
      expect(migrate).toHaveBeenCalledWith(room_uid, fixture.database);
      expect(fixture.vault.$transaction).toHaveBeenCalledTimes(2);
    }
  });

  test('does not migrate on other database errors', async () => {
    const fixture = create_fixture();
    const error = Object.assign(new Error('SQLITE_BUSY'), { code: 'P1008' });
    fixture.transcript.upsert.mockRejectedValueOnce(error);

    await expect(
      service_transcript.internal(body, `Bearer ${token}`, fixture.database, fixture.redis),
    ).rejects.toBe(error);
    expect(migrate).not.toHaveBeenCalled();
  });

  test('appends one transcript.segment event per saved phrase to the room stream', async () => {
    const fixture = create_fixture();

    await service_transcript.internal(body, `Bearer ${token}`, fixture.database, fixture.redis);

    const xadd = fixture.send.mock.calls.filter(([command]) => command === 'XADD');
    expect(xadd).toHaveLength(1);
    const args = xadd[0]![1];
    expect(args.slice(0, 5)).toEqual([`room:${room_uid}:events`, 'MAXLEN', '~', '10000', '*']);
    expect(args[5]).toBe('type');
    expect(args[6]).toBe('transcript.segment');
    const data = JSON.parse(args[8]!);
    expect(data).toEqual({
      room_uid,
      transcript_id: 11,
      transcript_segment_id: 'SG_1',
      user_id: 7,
      transcript_language: 'fr-FR',
      transcript_started_ms: 1200,
      transcript_ended_ms: 2400,
    });
    // Ids only: the text stays in the vault.
    expect(args.join(' ')).not.toContain('Bonjour');
    expect(fixture.send).toHaveBeenCalledWith('EXPIRE', [`room:${room_uid}:events`, String(2 * 24 * 60 * 60)]);
  });

  test('fails the batch when the stream append fails, so the worker retries', async () => {
    const fixture = create_fixture();
    const error = new Error('redis down');
    fixture.send.mockRejectedValueOnce(error);

    await expect(
      service_transcript.internal(body, `Bearer ${token}`, fixture.database, fixture.redis),
    ).rejects.toBe(error);
  });

  test('accepts late batches during the grace period after the room closed', async () => {
    const fixture = create_fixture();
    fixture.vault.room.findFirst.mockResolvedValue({
      room_id: 4,
      room_status: 'closed',
      room_closed_at: new Date(Date.now() - 5_000),
    });

    const result = await service_transcript.internal(body, `Bearer ${token}`, fixture.database, fixture.redis);

    expect(result).toEqual({ data: { saved: 1 } });
  });

  test('refuses batches once the transcript is sealed', async () => {
    const fixture = create_fixture();
    fixture.vault.room.findFirst.mockResolvedValue({
      room_id: 4,
      room_status: 'closed',
      room_closed_at: new Date(Date.now() - 16_000),
    });

    await expect(
      service_transcript.internal(body, `Bearer ${token}`, fixture.database, fixture.redis),
    ).rejects.toBe(lib_error.room_closed);
    expect(fixture.vault.$transaction).not.toHaveBeenCalled();
    expect(fixture.send).not.toHaveBeenCalled();
    // On the record with the count, never the words.
    const audited = fixture.vault.audit.create.mock.calls.map(([args]) => args.data);
    expect(audited).toMatchObject([{ audit_action: 'span_rejected_sealed', audit_metadata: { agent: 'ingest', segments: 1 } }]);
    expect(JSON.stringify(audited)).not.toContain('Bonjour');
  });
});
