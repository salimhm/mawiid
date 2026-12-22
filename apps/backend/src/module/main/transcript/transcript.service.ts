import { createHash, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import type { RedisClient } from 'bun';
import type { Static } from 'elysia';
import type { create_database_client } from '@db/client.db';
import { ai_audit_append } from '@ai/audit.ai';
import { ai_error_name } from '@ai/log.ai';
import { apply_migration } from '@db/utils.db';
import { lib_error } from '@lib/error.lib';
import { lib_room_stream_append, lib_room_transcript_sealed_at } from '@lib/room-stream.lib';
import { room_stream_event } from '@contracts/room';
import { dto_transcript } from '@module/main/transcript/transcript.dto';
import { service_room_route } from '@module/main/participants/room-route.service';
import { service_vault_migration } from '@module/main/vault/vault-migration.service';

const transcript_migration_directory = join(import.meta.dir, '../../../../prisma/tenant/migrations');

function transcript_digest(value: string) {
  return createHash('sha256').update(value).digest();
}

function transcript_authorized(authorization: string | undefined) {
  const token = process.env.INTERNAL_SERVICE_TOKEN;
  const [scheme, value] = authorization?.split(' ') ?? [];
  if (!token || scheme !== 'Bearer' || !value) return false;
  return timingSafeEqual(transcript_digest(value), transcript_digest(token));
}

export const service_transcript = {
  async internal(
    body: Static<typeof dto_transcript.internal.body>,
    authorization: string | undefined,
    database: ReturnType<typeof create_database_client>,
    redis: RedisClient,
  ): Promise<Static<typeof dto_transcript.internal.response>> {
    if (!transcript_authorized(authorization)) throw lib_error.unauthorized;

    const vault = await service_room_route.find(body.room_uid, database, redis);
    const room = await vault.room.findFirst({
      where: { room_uid: body.room_uid, deleted_at: null },
      select: { room_id: true, room_status: true, room_closed_at: true },
    });
    if (!room) throw lib_error.room_not_found;
    // Sealed: the room closed and its grace period for late batches is over.
    if (
      room.room_status === 'closed' &&
      (!room.room_closed_at || Date.now() > lib_room_transcript_sealed_at(room.room_closed_at).getTime())
    ) {
      // Dropped, and on the record: how many, never what was said (book §6).
      await ai_audit_append(vault, {
        room_id: room.room_id,
        room_uid: body.room_uid,
        user_id: null,
        agent: 'ingest',
        action: 'span_rejected_sealed',
        metadata: { segments: body.segments.length },
      }).catch((error) => console.error('Could not audit phrases refused after the seal', body.room_uid, ai_error_name(error)));
      throw lib_error.room_closed;
    }

    const save = () =>
      vault.$transaction(async (transaction) => {
        const saved: { transcript_id: number; segment: (typeof body.segments)[number] }[] = [];
        for (const segment of body.segments) {
          const transcript = await transaction.transcript.upsert({
            where: {
              room_id_transcript_segment_id: {
                room_id: room.room_id,
                transcript_segment_id: segment.transcript_segment_id,
              },
            },
            create: {
              room_id: room.room_id,
              user_id: segment.user_id,
              transcript_segment_id: segment.transcript_segment_id,
              transcript_language: segment.transcript_language,
              transcript_text: segment.transcript_text.trim(),
              transcript_started_ms: segment.transcript_started_ms,
              transcript_ended_ms: Math.max(segment.transcript_ended_ms, segment.transcript_started_ms),
              transcript_confidence: segment.transcript_confidence ?? null,
            },
            update: {},
          });
          saved.push({ transcript_id: transcript.transcript_id, segment });
          for (const translation of segment.translations) {
            await transaction.translation.upsert({
              where: {
                transcript_id_translation_language: {
                  transcript_id: transcript.transcript_id,
                  translation_language: translation.translation_language,
                },
              },
              create: {
                transcript_id: transcript.transcript_id,
                translation_language: translation.translation_language,
                translation_text: translation.translation_text.trim(),
              },
              update: {},
            });
          }
        }
        return saved;
      });

    let saved: Awaited<ReturnType<typeof save>>;
    try {
      saved = await save();
    } catch (error) {
      if (!service_vault_migration.schema_missing(error)) throw error;
      await service_transcript.migrate(body.room_uid, database);
      saved = await save();
    }

    // One event per phrase on the room stream, after the save (guideline §8.1 step 4). A retried
    // batch appends again; the agents dedupe on transcript_segment_id.
    await lib_room_stream_append(
      redis,
      body.room_uid,
      saved.map(({ transcript_id, segment }) => ({
        type: room_stream_event.transcript_segment,
        data: {
          room_uid: body.room_uid,
          transcript_id,
          transcript_segment_id: segment.transcript_segment_id,
          user_id: segment.user_id,
          transcript_language: segment.transcript_language,
          transcript_started_ms: segment.transcript_started_ms,
          transcript_ended_ms: Math.max(segment.transcript_ended_ms, segment.transcript_started_ms),
        },
      })),
    );

    return { data: { saved: body.segments.length } };
  },

  async migrate(room_uid: string, database: ReturnType<typeof create_database_client>) {
    if (database.shared_vault) return;
    const route = await database.main_db.roomRoute.findFirst({
      where: { room_uid, deleted_at: null },
      select: { vault: { select: { vault_database_url: true } } },
    });
    if (!route) throw lib_error.room_not_found;
    await apply_migration(
      route.vault.vault_database_url,
      transcript_migration_directory,
      process.env.TURSODB_GROUP_TOKEN!,
    );
  },
};
