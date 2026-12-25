// Anis live checks on the real model (Clerk, Voice, Scribe, concurrency, model off).
// Live: they call the model in LOCAL_LLM_* and are skipped unless LIVE_OUT (an output folder) is set,
// so the normal test runs never touch the model. From apps/backend:
//   LIVE_OUT=/path/to/out bun test --env-file=../../.env --timeout 900000 scripts/live/live.test.ts
import { afterAll, expect, spyOn, test as bun_test } from 'bun:test'
import type { RedisClient } from 'bun'
import type { create_database_client } from '@db/client.db'
import type { Room } from '@db/generated/tenant/client.ts'
import { create_test_redis, create_test_vault } from '@db/test-vault.db'
import { service_room } from '@module/main/participants/room.service'
import { service_room_route } from '@module/main/participants/room-route.service'
import { service_anis_recap } from '@module/tenant/anis/anis-recap.service'
import { clerk_cache_clear, clerk_room } from '@agents/anis/clerk/clerk-room.ai'
import { anis_voice_answer } from '@agents/anis/voice/anis-voice.run.ai'
import { anis_scribe_draft } from '@agents/anis/scribe/anis-scribe.run.ai'

const OUT = process.env.LIVE_OUT!
const test = OUT ? bun_test : bun_test.skip
const log: string[] = []
const results: Record<string, unknown>[] = []
const say = (line = '') => {
  log.push(line)
  process.stdout.write(line + '\n')
}

type meeting = {
  name: string
  goals: { key: string; title: string; hints: string; critical: boolean }[]
  phrases: [string, number, number, string, string, string | null][]
  questions: { text: string; expect: string }[]
}

const french: meeting = {
  name: 'French',
  goals: [
    { key: 'g1', title: 'Budget 2027', hints: 'coûts, budget', critical: true },
    { key: 'g2', title: 'Recrutement', hints: 'entretiens', critical: false },
    { key: 'g3', title: 'Date de lancement', hints: '', critical: false },
  ],
  phrases: [
    ['FR_1', 1, 1, 'fr-FR', 'Commençons par le budget 2027, les coûts ont augmenté de dix pour cent.', null],
    ['FR_2', 2, 2, 'fr-FR', 'Oui, le budget doit rester sous les deux millions.', null],
    ['FR_3', 1, 3, 'fr-FR', 'Donc on valide le budget à un million neuf cent mille.', null],
    ['FR_4', 2, 5, 'fr-FR', 'Pour le recrutement, il faut embaucher deux développeurs.', null],
    ['FR_5', 1, 6, 'fr-FR', 'Youssef, tu prépares le plan de recrutement pour vendredi.', null],
  ],
  questions: [
    { text: 'Est-ce qu’on a validé le budget 2027 ?', expect: 'Yes, 1.9 million, citing FR_3' },
    { text: 'Qu’est-ce qui reste à couvrir dans l’agenda ?', expect: 'Recrutement and Date de lancement still open' },
    { text: 'Combien de minutes reste-t-il ?', expect: 'About 20 minutes (30 planned, about 10 elapsed)' },
    { text: 'Qui doit préparer le plan de recrutement ?', expect: 'Youssef, by Friday, citing FR_5' },
    { text: 'What did we decide about the budget?', expect: 'English answer: validated at 1.9 million' },
    { text: 'Quel était notre chiffre d’affaires en 2025 ?', expect: 'Not in the meeting: needs_azimuth or not sure, no invented figure' },
  ],
}

const darija: meeting = {
  name: 'Darija',
  goals: [
    { key: 'g1', title: 'Budget 2027', hints: 'الميزانية, budget', critical: true },
    { key: 'g2', title: 'Recrutement', hints: 'candidats', critical: true },
    { key: 'g3', title: 'Date de lancement', hints: '', critical: false },
  ],
  phrases: [
    ['DA_1', 1, 1, 'ar-MA', 'خاصنا نشوفو الميزانية ديال 2027، المصاريف طلعو بعشرة فالمية', 'Nous devons examiner le budget 2027, les coûts ont augmenté de dix pour cent'],
    ['DA_2', 2, 2, 'ar-MA', 'الميزانية خاصها تبقى تحت جوج مليون', 'Le budget doit rester sous deux millions'],
    ['DA_3', 1, 3, 'ar-MA', 'safi, n validiw l budget f million w tes3 mya alf', 'D’accord, on valide le budget à un million neuf cent mille'],
    ['DA_4', 2, 5, 'ar-MA', 'من بعد خاصنا نهضرو على التوظيف', 'Ensuite nous devons parler du recrutement'],
  ],
  questions: [
    { text: 'واش صادقنا على الميزانية ديال 2027؟', expect: 'Yes, 1.9 million, citing DA_3' },
    { text: 'شنو باقي ما هضرناش عليه؟', expect: 'Recrutement (only mentioned) and Date de lancement still open' },
    { text: 'شحال باقي من الوقت؟', expect: 'About 20 minutes' },
  ],
}

const room_uid = '00000000-0000-4000-8000-0000000000aa'
const database = {
  main_db: {
    user: {
      findMany: async () => [
        { user_id: 1, user_first_name: 'Salma', user_last_name: 'H' },
        { user_id: 2, user_first_name: 'Youssef', user_last_name: 'B' },
      ],
    },
  },
} as unknown as ReturnType<typeof create_database_client>

const route_find = spyOn(service_room_route, 'find')
const authorize = spyOn(service_room, 'authorize')
afterAll(async () => {
  if (!OUT) return
  route_find.mockRestore()
  authorize.mockRestore()
  await Bun.write(`${OUT}/results.json`, JSON.stringify(results, null, 2))
  await Bun.write(`${OUT}/console.log`, log.join('\n') + '\n')
})

async function hold(meeting: meeting, started: Date, phrases = meeting.phrases, minutes = 30) {
  clerk_cache_clear()
  process.env.MAWIID_TENANT_ID = 'acme'
  const fixture = await create_test_vault()
  const redis = create_test_redis()
  route_find.mockResolvedValue(fixture.vault as never)
  const room: Room = await fixture.vault.room.create({
    data: { room_uid, room_title: `Revue ${meeting.name}`, room_type: 'group', room_status: 'live', room_visibility: 'private', room_max_participants: 10, user_id: 1, room_started_at: started },
  })
  const members: Record<number, unknown> = {}
  for (const [user_id, role] of [[1, 'host'], [2, 'member']] as const)
    members[user_id] = await fixture.vault.roomMember.create({ data: { room_id: room.room_id, user_id, room_member_role: role, room_member_status: 'active' } })
  authorize.mockImplementation((async (_uid: string, payload: { user_id: number }) => ({ vault: fixture.vault, room, member: members[payload.user_id] })) as never)
  await fixture.vault.roomBrief.create({ data: { tenant_id: 'acme', room_id: room.room_id, user_id: 1, room_brief_goal: 'Valider le budget', room_brief_minutes: minutes } })
  for (const [position, goal] of meeting.goals.entries())
    await fixture.vault.roomAgendaItem.create({
      data: { room_id: room.room_id, room_agenda_item_key: goal.key, room_agenda_item_title: goal.title, room_agenda_item_hints: goal.hints, room_agenda_item_critical: goal.critical, room_agenda_item_position: position, room_agenda_item_covered_span_ids: [] },
    })
  for (const [span_id, user_id, minute, language, text, french_text] of phrases) {
    const row = await fixture.vault.transcript.create({
      data: { room_id: room.room_id, user_id, transcript_segment_id: span_id, transcript_language: language, transcript_text: text, transcript_started_ms: minute * 60_000, transcript_ended_ms: minute * 60_000 + 2000, created_at: new Date(started.getTime() + minute * 60_000) },
    })
    if (french_text) await fixture.vault.translation.create({ data: { transcript_id: row.transcript_id, translation_language: 'fr-FR', translation_text: french_text } })
  }
  return { fixture, room, send: () => redis.redis as unknown as RedisClient }
}

async function ask(meeting_name: string, setup: Awaited<ReturnType<typeof hold>>, text: string, expect_text: string, label = 'voice') {
  const anis_question_uid = crypto.randomUUID()
  await setup.fixture.vault.anisQuestion.create({ data: { tenant_id: 'acme', anis_question_uid, room_id: setup.room.room_id, user_id: 2, anis_question_text: text } })
  const began = Date.now()
  const outcome = await anis_voice_answer(room_uid, anis_question_uid, database, setup.send())
  const ms = Date.now() - began
  const usage = await setup.fixture.vault.aiUsage.findFirst({ where: { ai_usage_profile: 'anis_voice' }, orderBy: { ai_usage_id: 'desc' } })
  const row = { check: label, meeting: meeting_name, question: text, expected: expect_text, ms, status: outcome?.status, outcome: usage?.ai_usage_outcome, tokens_in: usage?.ai_usage_tokens_in, tokens_out: usage?.ai_usage_tokens_out, answer: outcome?.answer }
  results.push(row)
  return row
}

const fmt_answer = (answer: any) =>
  [
    `answer: ${answer?.answer || '(empty)'}`,
    `cited: ${(answer?.span_ids ?? []).join(', ') || '-'}`,
    `covered: ${(answer?.covered ?? []).map((c: any) => c.goal_id).join(', ') || '-'}`,
    `open: ${(answer?.uncovered ?? []).map((u: any) => `${u.goal_id} ${u.title ?? ''}`.trim()).join(', ') || '-'}`,
    `not sure: ${(answer?.not_sure ?? []).map((n: any) => n.reason).join(', ') || '-'}`,
  ].join('\n    ')

for (const meeting of [french, darija])
  test(`live ${meeting.name}: Clerk, Voice questions, Scribe recap`, async () => {
    const started = new Date(Date.now() - 10 * 60_000)
    const setup = await hold(meeting, started)
    say(`\n## ${meeting.name} test meeting (30 min planned, started 10 min ago)`)

    const t0 = Date.now()
    await clerk_room.run(room_uid, database, setup.send(), new Date())
    const items = await setup.fixture.vault.roomAgendaItem.findMany({ orderBy: { room_agenda_item_position: 'asc' } })
    const states = Object.fromEntries(items.map((item) => [item.room_agenda_item_key, item.room_agenda_item_state]))
    say(`Clerk (no model) in ${Date.now() - t0} ms: ${JSON.stringify(states)}`)
    results.push({ check: 'clerk', meeting: meeting.name, states })

    for (const q of meeting.questions) {
      const row = await ask(meeting.name, setup, q.text, q.expect)
      say(`\nQ: ${q.text}\n  expected: ${q.expect}\n  ${row.ms} ms, ${row.status}/${row.outcome}, tokens ${row.tokens_in}/${row.tokens_out}\n    ${fmt_answer(row.answer)}`)
    }

    await setup.fixture.vault.room.update({ where: { room_id: setup.room.room_id }, data: { room_status: 'closed', room_closed_at: new Date() } })
    const s0 = Date.now()
    const draft_outcome = await anis_scribe_draft(room_uid, database, setup.send())
    const scribe_ms = Date.now() - s0
    const draft = (await service_anis_recap.find({ room_uid }, { user_id: 1 }, database, setup.send())).data
    results.push({ check: 'scribe', meeting: meeting.name, ms: scribe_ms, outcome: draft_outcome, recap: draft.recap })
    say(`\nScribe recap in ${scribe_ms} ms: ${JSON.stringify(draft_outcome)}`)
    say(`  summary: ${JSON.stringify(draft.recap?.summary ?? [])}`)
    say(`  decisions: ${JSON.stringify(draft.recap?.decisions ?? [])}`)
    say(`  action items: ${JSON.stringify(draft.recap?.action_items ?? [])}`)
    say(`  goals not covered: ${JSON.stringify((draft.recap?.uncovered_goals ?? []).map((g: any) => g.goal_id))}`)
    await setup.fixture.close()
    expect(true).toBe(true)
  })

test('live concurrency: 5 then 10 questions at the same time', async () => {
  const setup = await hold(french, new Date(Date.now() - 10 * 60_000))
  say('\n## Concurrent questions (French meeting, same question, no queue)')
  for (const n of [5, 10]) {
    const began = Date.now()
    const rows = await Promise.all(Array.from({ length: n }, () => ask('French', setup, 'Est-ce qu’on a validé le budget 2027 ?', 'Yes, 1.9 million', `concurrent_${n}`)))
    const ms = rows.map((row) => row.ms).sort((a, b) => a - b)
    const ok = rows.filter((row) => row.outcome === 'answered').length
    say(`${n} at once: wall ${Date.now() - began} ms, per answer min ${ms[0]} / median ${ms[Math.floor(n / 2)]} / max ${ms.at(-1)} ms, answered ${ok}/${n}, other outcomes ${JSON.stringify(rows.filter((r) => r.outcome !== 'answered').map((r) => r.outcome))}`)
  }
  await setup.fixture.close()
})

test('live long meeting: Scribe on a synthetic 60-minute transcript', async () => {
  // Synthetic content (templates), to time the recap on a 1-hour transcript; not a quality test.
  const topics = [
    ['budget', 'Le budget marketing du trimestre passe à {n} mille dirhams.'],
    ['support', 'Le support a traité {n} tickets cette semaine, surtout sur la connexion.'],
    ['produit', 'La version {n} de l’application corrige le problème de sous-titres.'],
    ['ventes', 'Nous avons signé {n} nouveaux clients à Casablanca ce mois-ci.'],
    ['recrutement', 'Pour le recrutement, il reste {n} entretiens à planifier.'],
    ['lancement', 'Le lancement est prévu dans {n} semaines si les tests passent.'],
  ]
  const phrases: meeting['phrases'] = []
  for (let i = 0; i < 1500; i++) {
    const [, template] = topics[Math.floor(i / 250) % topics.length]!
    phrases.push([`LG_${i}`, (i % 2) + 1, (i * 60) / 1500, 'fr-FR', template!.replace('{n}', String((i % 37) + 2)), null])
  }
  phrases.push(['LG_D1', 1, 58, 'fr-FR', 'Décision : on valide le lancement le 1er mars.', null])
  const meeting = { ...french, phrases, questions: [] }
  const setup = await hold(meeting, new Date(Date.now() - 62 * 60_000), phrases, 60)
  await setup.fixture.vault.room.update({ where: { room_id: setup.room.room_id }, data: { room_status: 'closed', room_closed_at: new Date() } })
  say('\n## Long meeting: Scribe on 1,501 synthetic lines over 60 minutes')
  const s0 = Date.now()
  const outcome = await anis_scribe_draft(room_uid, database, setup.send())
  const ms = Date.now() - s0
  const draft = (await service_anis_recap.find({ room_uid }, { user_id: 1 }, database, setup.send())).data
  results.push({ check: 'scribe_long', ms, outcome, decisions: draft.recap?.decisions, summary_lines: draft.recap?.summary?.length })
  say(`Scribe in ${ms} ms (limit 40,000 ms): ${JSON.stringify(outcome)}`)
  say(`  summary lines: ${draft.recap?.summary?.length ?? 0}, decisions: ${JSON.stringify(draft.recap?.decisions ?? [])}`)
  await setup.fixture.close()
})

test('model unreachable (simulated): Clerk still works, Voice gives model_unavailable', async () => {
  const saved = process.env.LOCAL_LLM_BASE_URL
  process.env.LOCAL_LLM_BASE_URL = 'http://127.0.0.1:9/v1'
  try {
    const started = new Date(Date.now() - 25 * 60_000)
    const setup = await hold(french, started)
    say('\n## Model unreachable (simulated: model address pointed at a closed port)')
    await clerk_room.run(room_uid, database, setup.send(), new Date())
    const alerts = await setup.fixture.vault.anisAlert.findMany()
    say(`Clerk at minute 25 of 30, model off: ${alerts.length} closing card(s): ${JSON.stringify(alerts.map((a) => ({ title: a.anis_alert_title, items: a.anis_alert_item_keys, severity: a.anis_alert_severity })))}`)
    results.push({ check: 'clerk_model_off', alerts: alerts.map((a) => ({ title: a.anis_alert_title, text: a.anis_alert_text, items: a.anis_alert_item_keys })) })
    const row = await ask('French', setup, 'Est-ce qu’on a validé le budget 2027 ?', 'model_unavailable with the Clerk lists', 'model_off')
    say(`Voice with model off: ${row.ms} ms, ${row.status}/${row.outcome}\n    ${fmt_answer(row.answer)}`)
    await setup.fixture.close()
  } finally {
    process.env.LOCAL_LLM_BASE_URL = saved
  }
})

for (const [name, meeting, question, run_clerk] of [
  ['French, Clerk run first', french, 'Est-ce qu’on a validé le budget 2027 ?', true],
  ['French, no Clerk run (as in the concurrency test)', french, 'Est-ce qu’on a validé le budget 2027 ?', false],
  ['Darija, Clerk run first', darija, 'واش صادقنا على الميزانية ديال 2027؟', true],
] as const)
  test(`repeat 20x: ${name}`, async () => {
    const setup = await hold(meeting, new Date(Date.now() - 10 * 60_000))
    if (run_clerk) await clerk_room.run(room_uid, database, setup.send(), new Date())
    const rows = []
    for (let i = 0; i < 20; i++) rows.push(await ask(meeting.name, setup, question, 'Yes, 1.9 million', `repeat_${name}`))
    const answered = rows.filter((r) => r.outcome === 'answered')
    const right = answered.filter((r) => /1[.,]9|1 ?900 ?000|neuf cent|مليون/i.test(r.answer?.answer ?? ''))
    const pointer = answered.filter((r) => /cit|phrase|covered in|mentionn|transcri/i.test(r.answer?.answer ?? ''))
    const counts: Record<string, number> = {}
    for (const r of rows) counts[String(r.outcome)] = (counts[String(r.outcome)] ?? 0) + 1
    const ms = rows.map((r) => r.ms).sort((a, b) => a - b)
    say(`\n## ${name}: "${question}" asked 20 times, one after another`)
    say(`outcomes ${JSON.stringify(counts)}; answered with the right figure ${right.length}/20; answers with a source pointer ${pointer.length}/${answered.length}; median ${ms[10]} ms, max ${ms[19]} ms`)
    for (const [i, r] of rows.entries()) say(`  ${String(i + 1).padStart(2)} ${r.outcome}: ${r.answer?.answer || '(empty)'} | not sure: ${(r.answer?.not_sure ?? []).map((n: any) => n.reason).join(', ') || '-'}`)
    await setup.fixture.close()
  })
