import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'
import type { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import type { Room } from '@db/generated/tenant/client.ts'
import { create_test_redis, create_test_vault } from '@db/test-vault.db'
import { lib_error } from '@lib/error.lib'
import { service_room } from '@module/main/participants/room.service'
import { service_room_route } from '@module/main/participants/room-route.service'
import { service_anis_recap } from '@module/tenant/anis/anis-recap.service'
import { clerk_room } from '@agents/anis/clerk/clerk-room.ai'
import { ai_audit_verify } from '@ai/audit.ai'
import { anis_voice_answer } from '@agents/anis/voice/anis-voice.run.ai'
import { anis_scribe_draft } from '@agents/anis/scribe/anis-scribe.run.ai'

// Sprint plan, Saad: "Test the Clerk alerts, live questions and the recap on test meetings in
// French and Darija", and "check the red lines". Each test meeting goes the whole way: the brief,
// the spoken phrases, the Clerk during the meeting, a live question to Anis Voice, the room
// closing, Scribe's draft, the host's confirm and the export. The model is a stand-in for vLLM
// that answers from what it is given, so the checks are on the platform's side of the contract.

type meeting = {
  name: string
  question: string
  goals: { key: string; title: string; hints: string; critical: boolean }[]
  // [span_id, user_id, minute, language, spoken text, French translation or null]
  phrases: [string, number, number, string, string, string | null][]
  // The goals the Clerk should see by minute 25 of 30.
  states: Record<string, 'open' | 'touched' | 'covered'>
  // The span the decision is on (the model cites it from the chunk it is given).
  decision_span: string
}

const french: meeting = {
  name: 'French',
  question: 'Est-ce qu’on a validé le budget 2027 ?',
  goals: [
    { key: 'g1', title: 'Budget 2027', hints: 'coûts', critical: true },
    { key: 'g2', title: 'Recrutement', hints: 'embaucher', critical: false },
    { key: 'g3', title: 'Date de lancement', hints: '', critical: false },
  ],
  phrases: [
    ['FR_1', 1, 1, 'fr-FR', 'Commençons par le budget 2027, les coûts ont augmenté de dix pour cent.', null],
    ['FR_2', 2, 2, 'fr-FR', 'Oui, le budget doit rester sous les deux millions.', null],
    ['FR_3', 1, 3, 'fr-FR', 'Donc on valide le budget à un million neuf cent mille.', null],
    ['FR_4', 2, 5, 'fr-FR', 'Pour le recrutement, il faut embaucher deux développeurs.', null],
    ['FR_5', 1, 6, 'fr-FR', 'Anis, est-ce qu’on a parlé de la date de lancement ?', null],
  ],
  states: { g1: 'covered', g2: 'touched', g3: 'open' },
  decision_span: 'FR_3',
}

// Darija as people speak it: Arabic script, and Latin script (Arabizi) mixed with French words.
// The captions save a French translation of each phrase, which the Clerk and Scribe read too.
const darija: meeting = {
  name: 'Darija',
  question: 'واش صادقنا على الميزانية ديال 2027؟',
  goals: [
    { key: 'g1', title: 'Budget 2027', hints: 'الميزانية', critical: true },
    { key: 'g2', title: 'Recrutement', hints: 'التوظيف', critical: true },
    { key: 'g3', title: 'Date de lancement', hints: '', critical: false },
  ],
  phrases: [
    ['DA_1', 1, 1, 'ar-MA', 'خاصنا نشوفو الميزانية ديال 2027، المصاريف طلعو بعشرة فالمية', 'Nous devons examiner le budget 2027, les coûts ont augmenté de dix pour cent'],
    ['DA_2', 2, 2, 'ar-MA', 'الميزانية خاصها تبقى تحت جوج مليون', 'Le budget doit rester sous deux millions'],
    ['DA_3', 1, 3, 'ar-MA', 'safi, n validiw l budget f million w tes3 mya alf', 'D’accord, on valide le budget à un million neuf cent mille'],
    ['DA_4', 2, 5, 'ar-MA', 'من بعد خاصنا نهضرو على التوظيف', 'Ensuite nous devons parler du recrutement'],
    ['DA_5', 1, 6, 'ar-MA', 'أنيس واش هضرنا على date de lancement؟', 'Anis, avons-nous parlé de la date de lancement ?'],
  ],
  states: { g1: 'covered', g2: 'touched', g3: 'open' },
  decision_span: 'DA_3',
}

// The stand-in for vLLM. Voice: one search, then an answer citing what the search returned and
// the goals the tools said are not covered. Scribe: one decision and one action item on the
// decision span, plus a decision on a span that does not exist (it must be dropped).
const requests: { tools: boolean; text: string }[] = []
let current: meeting = french
let server: ReturnType<typeof Bun.serve>

type fake_message = { role: string; content: unknown; tool_calls?: unknown }
const text_of = (message: fake_message) =>
  typeof message.content === 'string' ? message.content : Array.isArray(message.content) ? (message.content as { text?: string }[]).map((part) => part.text ?? '').join('') : ''

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    async fetch(request) {
      const body = (await request.json()) as { model: string; messages: fake_message[]; tools?: unknown[] }
      const text = body.messages.map(text_of).join('\n')
      requests.push({ tools: Boolean(body.tools?.length), text })
      let message: Record<string, unknown>
      if (body.tools?.length && !body.messages.some((entry) => entry.role === 'tool')) {
        message = {
          role: 'assistant',
          content: null,
          tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'meeting_search_transcript', arguments: JSON.stringify({ query: 'budget' }) } }],
        }
      } else if (body.tools?.length) {
        const found = [...new Set(body.messages.filter((entry) => entry.role === 'tool').flatMap((entry) => text_of(entry).match(/(?:FR|DA)_\d+/g) ?? []))]
        message = {
          role: 'assistant',
          content: JSON.stringify({
            answer: current === darija ? 'إيه، صادقتو على الميزانية: مليون و تسعمية ألف.' : 'Oui, le budget 2027 est validé à 1,9 million.',
            span_ids: [...found, 'XX_9'],
            covered: [{ goal_id: 'g1', span_ids: found }],
            uncovered: [{ goal_id: 'g3', title: 'Date de lancement', evidence: 'no covering span' }],
            not_sure: [],
          }),
        }
      } else {
        message = {
          role: 'assistant',
          content: JSON.stringify({
            summary: [{ text: 'Le budget 2027 a été discuté et validé.', span_ids: [current.decision_span] }],
            decisions: [
              { text: 'Budget 2027 validé à 1,9 million.', span_ids: [current.decision_span] },
              { text: 'Lancement fixé au 1er mars.', span_ids: ['XX_404'] },
            ],
            action_items: [{ text: 'Préparer le plan de recrutement', proposed_owner_user_id: 2, due: 'vendredi', span_ids: [current.decision_span] }],
          }),
        }
      }
      return Response.json({
        id: 'x',
        object: 'chat.completion',
        created: 0,
        model: body.model,
        choices: [{ index: 0, message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }],
        usage: { prompt_tokens: 200, completion_tokens: 60, total_tokens: 260 },
      })
    },
  })
  process.env.LOCAL_LLM_BASE_URL = `http://127.0.0.1:${server.port}/v1`
  process.env.LOCAL_LLM_BASE_API_KEY = 'k'
  process.env.LOCAL_LLM_MODEL = 'qwen3-30b-a3b'
})

const saved_tenant = process.env.MAWIID_TENANT_ID
const route_find = spyOn(service_room_route, 'find')
const authorize = spyOn(service_room, 'authorize')
afterAll(() => {
  server.stop(true)
  route_find.mockRestore()
  authorize.mockRestore()
  process.env.MAWIID_TENANT_ID = saved_tenant
})

// Everything the services write to the console or the process streams during a meeting.
const logged: string[] = []
const spies: { mockRestore(): void }[] = []
function capture_logs() {
  logged.length = 0
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
    spies.push(spyOn(console, method).mockImplementation((...args: unknown[]) => void logged.push(args.map((arg) => (arg instanceof Error ? `${arg.message} ${arg.stack}` : typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '))))
  for (const stream of [process.stdout, process.stderr])
    spies.push(spyOn(stream, 'write').mockImplementation(((chunk: unknown) => (logged.push(String(chunk)), true)) as never))
}

const room_uid = '00000000-0000-4000-8000-000000000042'
const started = new Date('2026-12-09T09:00:00.000Z')
const at = (minutes: number) => new Date(started.getTime() + minutes * 60_000)
const database = {
  main_db: {
    user: {
      findMany: mock(async () => [
        { user_id: 1, user_first_name: 'Salma', user_last_name: 'H' },
        { user_id: 2, user_first_name: 'Youssef', user_last_name: 'B' },
      ]),
    },
  },
} as unknown as ReturnType<typeof create_database_client>
let fixture: Awaited<ReturnType<typeof create_test_vault>>
let room: Room
let redis: ReturnType<typeof create_test_redis>
const send = () => redis.redis as unknown as RedisClient

async function hold(meeting: meeting) {
  current = meeting
  room = await fixture.vault.room.create({
    data: { room_uid, room_title: `Revue ${meeting.name}`, room_type: 'group', room_status: 'live', room_visibility: 'private', room_max_participants: 10, user_id: 1, room_started_at: started },
  })
  const members = {} as Record<number, Awaited<ReturnType<typeof fixture.vault.roomMember.create>>>
  for (const [user_id, role] of [[1, 'host'], [2, 'member']] as const)
    members[user_id] = await fixture.vault.roomMember.create({ data: { room_id: room.room_id, user_id, room_member_role: role, room_member_status: 'active' } })
  authorize.mockImplementation((async (_uid: string, payload: { user_id: number }) => ({ vault: fixture.vault, room, member: members[payload.user_id]! })) as never)
  await fixture.vault.roomBrief.create({ data: { tenant_id: 'acme', room_id: room.room_id, user_id: 1, room_brief_goal: 'Valider le budget', room_brief_minutes: 30 } })
  for (const [position, goal] of meeting.goals.entries())
    await fixture.vault.roomAgendaItem.create({
      data: {
        room_id: room.room_id,
        room_agenda_item_key: goal.key,
        room_agenda_item_title: goal.title,
        room_agenda_item_hints: goal.hints,
        room_agenda_item_critical: goal.critical,
        room_agenda_item_position: position,
        room_agenda_item_covered_span_ids: [],
      },
    })
  for (const [span_id, user_id, minute, language, text, french_text] of meeting.phrases) {
    const row = await fixture.vault.transcript.create({
      data: { room_id: room.room_id, user_id, transcript_segment_id: span_id, transcript_language: language, transcript_text: text, transcript_started_ms: minute * 60_000, transcript_ended_ms: minute * 60_000 + 2000, created_at: at(minute) },
    })
    if (french_text) await fixture.vault.translation.create({ data: { transcript_id: row.transcript_id, translation_language: 'fr-FR', translation_text: french_text } })
  }
}

// Every piece of meeting content a log line must never carry: the question, what was said, the
// translations, and the answers and recap lines the model wrote.
const meeting_text = (meeting: meeting) => [
  meeting.question,
  ...meeting.phrases.flatMap(([, , , , text, french_text]) => [text, french_text ?? '']).filter(Boolean),
  'budget 2027 est validé',
  'صادقتو على الميزانية',
  'Budget 2027 validé',
  'plan de recrutement',
]

beforeEach(async () => {
  requests.length = 0
  process.env.MAWIID_TENANT_ID = 'acme'
  fixture = await create_test_vault()
  redis = create_test_redis()
  route_find.mockResolvedValue(fixture.vault as never)
  capture_logs()
})

afterEach(async () => {
  for (const spy of spies.splice(0)) spy.mockRestore()
  await fixture.close()
})

for (const meeting of [french, darija])
  describe(`test meeting in ${meeting.name}`, () => {
    test('Clerk: coverage during the meeting, and the closing alert names every open goal', async () => {
      await hold(meeting)

      await clerk_room.run(room_uid, database, send(), at(10))
      const items = await fixture.vault.roomAgendaItem.findMany({ orderBy: { room_agenda_item_position: 'asc' } })
      expect(Object.fromEntries(items.map((item) => [item.room_agenda_item_key, item.room_agenda_item_state]))).toEqual(meeting.states)
      // The covered goal cites the phrases that covered it; the question to Anis is not one.
      const covered = items.find((item) => item.room_agenda_item_key === 'g1')!
      expect(covered.room_agenda_item_covered_span_ids).toContain(meeting.decision_span)
      expect(covered.room_agenda_item_covered_span_ids).not.toContain(meeting.phrases.at(-1)![0])
      expect(await fixture.vault.anisAlert.count()).toBe(0)

      // Five minutes before the planned end: one alert, to the host, naming every open goal.
      const run = await clerk_room.run(room_uid, database, send(), at(25))
      expect(run.ran).toBe(true)
      const alerts = await fixture.vault.anisAlert.findMany()
      expect(alerts).toHaveLength(1)
      const critical_open = meeting.goals.filter((goal) => goal.critical && meeting.states[goal.key] !== 'covered').map((goal) => goal.key)
      expect(alerts[0]).toMatchObject({
        anis_alert_kind: 'closing',
        anis_alert_title: '5 minutes left',
        recipient_user_id: 1,
        tenant_id: 'acme',
        anis_alert_severity: critical_open.length ? 'alert' : 'warn',
      })
      expect([...(alerts[0]!.anis_alert_item_keys as string[])].sort()).toEqual(['g2', 'g3'])
      expect(alerts[0]!.anis_alert_text).toContain('“Recrutement”')
      expect(alerts[0]!.anis_alert_text).toContain('“Date de lancement”')

      // Once per kind; and none of it needed the model.
      await clerk_room.run(room_uid, database, send(), at(26))
      expect(await fixture.vault.anisAlert.count()).toBe(1)
      expect(requests).toHaveLength(0)
    })

    test('Voice: a live question in the meeting’s language, answered within 8 s, cited', async () => {
      await hold(meeting)
      await clerk_room.run(room_uid, database, send(), at(10))
      const anis_question_uid = crypto.randomUUID()
      await fixture.vault.anisQuestion.create({ data: { tenant_id: 'acme', anis_question_uid, room_id: room.room_id, user_id: 2, anis_question_text: meeting.question } })

      const began = Date.now()
      const outcome = await anis_voice_answer(room_uid, anis_question_uid, database, send())
      expect(Date.now() - began).toBeLessThan(8_000)

      expect(outcome?.status).toBe('answered')
      // The question went to the model as asked, in French or in Darija.
      expect(requests[0]!.text).toContain(meeting.question)
      // Only phrases of this meeting stay cited; the invented one is gone.
      expect(outcome!.answer.span_ids).toContain(meeting.decision_span)
      expect(outcome!.answer.span_ids).not.toContain('XX_9')
      expect(outcome!.answer.covered).toEqual([{ goal_id: 'g1', span_ids: expect.arrayContaining([meeting.decision_span]) }])
      expect(outcome!.answer.uncovered).toEqual([{ goal_id: 'g3', title: 'Date de lancement', evidence: 'no covering span' }])
      expect(outcome!.answer.question_id).toBe(anis_question_uid)
    })

    test('Scribe: the recap is drafted within 60 s, decisions only with their spans, confirmed, exported', async () => {
      await hold(meeting)
      await fixture.vault.room.update({ where: { room_id: room.room_id }, data: { room_status: 'closed', room_closed_at: at(28) } })

      const began = Date.now()
      const outcome = await anis_scribe_draft(room_uid, database, send())
      expect(Date.now() - began).toBeLessThan(60_000)
      expect(outcome).toMatchObject({ status: 'draft' })
      expect((outcome as { dropped: number }).dropped).toBeGreaterThan(0)

      // Darija reached the model as its saved French translation, under its own span_id.
      const scribe_input = requests.find((request) => !request.tools)!.text
      if (meeting === darija) {
        expect(scribe_input).not.toMatch(/[؀-ۿ]/)
        expect(scribe_input).toContain('on valide le budget')
      }
      // The question to Anis is not meeting content.
      expect(scribe_input).not.toContain(meeting.phrases.at(-1)![0])

      const draft = (await service_anis_recap.find({ room_uid }, { user_id: 1 }, database, send())).data
      expect(draft.status).toBe('draft')
      expect(draft.recap!.decisions).toEqual([{ text: 'Budget 2027 validé à 1,9 million.', span_ids: [meeting.decision_span], status: 'proposed' }])
      expect(draft.recap!.action_items).toMatchObject([{ proposed_owner: 2, status: 'proposed', span_ids: [meeting.decision_span] }])
      expect(draft.recap!.uncovered_goals.map((goal) => goal.goal_id).sort()).toEqual(['g2', 'g3'])
      expect(draft.recap!.tenant_id).toBe('acme')

      // Before the host confirms: the member sees nothing, and nobody can export.
      expect((await service_anis_recap.find({ room_uid }, { user_id: 2 }, database, send())).data.recap).toBeNull()
      await expect(service_anis_recap.export({ room_uid }, { user_id: 1 }, database, send())).rejects.toBe(lib_error.recap_not_confirmed)

      await service_anis_recap.confirm(
        { room_uid, decision: 'confirm', recap_draft_version: draft.recap_draft_version!, action_items: draft.recap!.action_items.map((item) => ({ ...item, keep: true })) },
        { user_id: 1 },
        database,
        send(),
      )
      const { data } = await service_anis_recap.export({ room_uid }, { user_id: 2 }, database, send())
      expect(data.markdown).toContain('- Budget 2027 validé à 1,9 million.')
      expect(data.markdown).toContain('- [ ] Préparer le plan de recrutement (Youssef B), due vendredi')
      expect(data.markdown).not.toContain('Lancement fixé')
    })

    test('red lines: tenant id on every record, no meeting text in logs or audit, an intact audit chain', async () => {
      await hold(meeting)
      await clerk_room.run(room_uid, database, send(), at(25))
      const anis_question_uid = crypto.randomUUID()
      await fixture.vault.anisQuestion.create({ data: { tenant_id: 'acme', anis_question_uid, room_id: room.room_id, user_id: 2, anis_question_text: meeting.question } })
      await anis_voice_answer(room_uid, anis_question_uid, database, send())
      // A failing model call, so the error path's logging is checked too.
      const failing = crypto.randomUUID()
      await fixture.vault.anisQuestion.create({ data: { tenant_id: 'acme', anis_question_uid: failing, room_id: room.room_id, user_id: 2, anis_question_text: meeting.question } })
      const broken = { specificationVersion: 'v3', provider: 'test', modelId: 'broken', supportedUrls: {}, doGenerate: async () => Promise.reject(new Error(`model echoed: ${meeting.question}`)), doStream: async () => Promise.reject(new Error('no')) }
      expect((await anis_voice_answer(room_uid, failing, database, send(), { model: broken as never, model_id: 'broken' }))?.status).toBe('failed')
      await fixture.vault.room.update({ where: { room_id: room.room_id }, data: { room_status: 'closed', room_closed_at: at(28) } })
      await anis_scribe_draft(room_uid, database, send())
      const draft = await fixture.vault.recapDraft.findFirstOrThrow()
      await service_anis_recap.confirm({ room_uid, decision: 'confirm', recap_draft_version: draft.recap_draft_version }, { user_id: 1 }, database, send())
      await service_anis_recap.export({ room_uid }, { user_id: 1 }, database, send())

      // Tenant id on every Anis record and every audit row.
      const records = [
        ...(await fixture.vault.anisAlert.findMany()),
        ...(await fixture.vault.anisQuestion.findMany()),
        ...(await fixture.vault.aiUsage.findMany()),
        ...(await fixture.vault.recapDraft.findMany()),
        ...(await fixture.vault.actionProposal.findMany()),
      ]
      expect(records.length).toBeGreaterThanOrEqual(7)
      expect(records.every((record) => record.tenant_id === 'acme')).toBe(true)
      const audits = await fixture.vault.audit.findMany()
      expect(audits.map((audit) => audit.audit_action)).toEqual(
        expect.arrayContaining(['anis.alert', 'anis.answer', 'anis.recap.draft', 'anis.recap.confirm', 'anis.recap.export']),
      )
      expect(audits.every((audit) => (audit.audit_metadata as { tenant_id?: string }).tenant_id === 'acme')).toBe(true)
      // Every one of those rows is on the room's hash chain, unbroken.
      expect(await ai_audit_verify(fixture.vault, room.room_id)).toEqual({ ok: true, rows: audits.length })

      // No prompt or meeting text in the logs, the usage rows or the audit (red line 11).
      const usage_and_audit = JSON.stringify([await fixture.vault.aiUsage.findMany(), audits])
      const logs = logged.join('\n')
      for (const text of meeting_text(meeting)) {
        expect(logs).not.toContain(text)
        expect(usage_and_audit).not.toContain(text)
      }
      expect(logs).toContain('Anis Voice failed')
    })
  })
