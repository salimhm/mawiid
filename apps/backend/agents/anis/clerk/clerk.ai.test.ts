import { describe, expect, test } from 'bun:test'
import { clerk_analyze, clerk_azimuth_query, clerk_due_alerts, clerk_result, clerk_tally, clerk_wake_query, type clerk_brief, type clerk_segment } from '@agents/anis/clerk/clerk.ai'
// The browser Clerk the server one was ported from: both must agree.
const browser_path = '../../../../../frontend/src/lib/anis.js'
const browser = (await import(browser_path)) as {
  analyze: (brief: unknown, transcript: unknown, manual: unknown, now: number) => any
  dueNudges: (brief: unknown, analysis: unknown, elapsed: number) => any[]
  wakeQuery: (text: string) => string | null
}

const brief: clerk_brief = {
  goal: 'Close Q1 planning',
  minutes: 30,
  items: [
    { key: 'p1', title: 'Budget review', hints: 'costs, spending', critical: true },
    { key: 'p2', title: 'Hiring plan for the mobile team', hints: '', critical: false },
    { key: 'p3', title: 'Lancement produit', hints: 'release, إطلاق', critical: true },
  ],
}

const transcript: clerk_segment[] = [
  { id: 's1', speaker_id: 1, text: 'Let us start with the budget, the costs went up.', at: 30 },
  { id: 's2', speaker_id: 2, text: 'Spending on cloud doubled this quarter.', at: 60 },
  { id: 's3', speaker_id: 1, text: 'Hey Anis, did we cover the budget?', at: 90 },
  { id: 's4', speaker_id: 3, text: 'Pour le lancement du produit, la date reste mars.', at: 400 },
  { id: 's5', speaker_id: 2, text: 'We need a plan for hiring on the mobile side.', at: 700 },
]

function browser_brief(value: clerk_brief) {
  return { ...value, items: value.items.map((item) => ({ id: item.key, title: item.title, hints: item.hints, critical: item.critical })) }
}

function browser_transcript(value: clerk_segment[]) {
  return value.map((segment) => ({
    id: segment.id,
    speaker: `user ${segment.speaker_id}`,
    speakerId: segment.speaker_id,
    text: segment.text,
    at: segment.at,
    wake: browser.wakeQuery(segment.text) !== null,
  }))
}

describe('clerk_analyze', () => {
  test('agrees with the browser Clerk on states and hits', () => {
    const server = clerk_analyze(brief, transcript, 700)
    const client = browser.analyze(browser_brief(brief), browser_transcript(transcript), {}, 700)
    expect(server.items.map((item) => [item.key, item.state, item.hits])).toEqual(
      client.items.map((item: { id: string; state: string; hits: number }) => [item.id, item.state, item.hits]),
    )
    expect(server.current?.key).toBe(client.current?.id)
  })

  test('one phrase with a cue covers a point, and is what it cites', () => {
    const analysis = clerk_analyze(brief, transcript, 700)
    expect(analysis.items[0]).toMatchObject({ state: 'covered', span_ids: ['s1', 's2'] })
    // Three words of the title and no cue: touched. Fewer: nothing.
    expect(analysis.items[1]).toMatchObject({ state: 'touched', span_ids: ['s5'] })
    expect(analysis.items[2]).toMatchObject({ state: 'open', hits: 0 })
  })

  test('a cue is a whole word or phrase, whatever its case and accents', () => {
    const state = (hints: string, text: string) =>
      clerk_analyze({ goal: '', minutes: 30, items: [{ key: 'p', title: 'x', hints, critical: false }] }, [{ id: 's', speaker_id: 1, text, at: 1 }], 1).items[0]!.state
    expect(state('bridge, 75', 'Le bridge est à +75.')).toBe('covered')
    expect(state('bridge', 'Two bridges were built.')).toBe('open')
    expect(state('déploiement', 'Le DEPLOIEMENT commence.')).toBe('covered')
    expect(state('20 novembre', 'Le test est le 20 novembre.')).toBe('covered')
    expect(state('20 novembre', 'Le 20, puis en novembre.')).toBe('open')
    expect(state('الميزانية، التوظيف', 'هضرنا على ميزانية هاد العام')).toBe('covered')
    expect(state('', 'x marks the spot')).toBe('open')
  })

  test('evidence starts over at the first cue, and the phrase that covered the point is always kept', () => {
    const one: clerk_brief = { goal: '', minutes: 30, items: [{ key: 'p', title: 'Hiring plan mobile team', hints: 'recruit', critical: false }] }
    const said = (id: string, text: string): clerk_segment => ({ id, speaker_id: 1, text, at: 1 })
    const lines = [said('touch', 'the hiring plan of the mobile team'), said('first', 'we recruit'), said('touch2', 'the hiring plan of the mobile team'), said('c2', 'recruit'), said('c3', 'recruit')]
    expect(clerk_analyze(one, lines).items[0]).toMatchObject({ state: 'covered', hits: 5, span_ids: ['first', 'c2', 'c3'] })
    expect(clerk_result(one, clerk_tally(one, lines, undefined, { span_ids: 2 })).items[0]!.span_ids).toEqual(['first', 'c3'])
  })

  test('a phrase under 0.45 confidence is not coverage; one without a score counts', () => {
    const state = (confidence?: number | null) => clerk_analyze(brief, [{ id: 's', speaker_id: 1, text: 'the costs', at: 1, confidence }], 1).items[0]!.state
    expect([state(0.449), state(0.45), state(null), state()]).toEqual(['open', 'covered', 'covered', 'covered'])
  })

  test('a question to Anis is not meeting content', () => {
    const only_question = clerk_analyze(brief, [{ id: 'q', speaker_id: 1, text: 'Anis, did we cover the costs?', at: 5 }], 5)
    expect(only_question.items[0]!.state).toBe('open')
  })

  test('a question to Azimuth is not meeting content either', () => {
    for (const text of ['Azimuth, what were the costs in Q3?', 'Hey Azimut, costs?', 'أزيموت شحال costs'])
      expect(clerk_analyze(brief, [{ id: 'q', speaker_id: 1, text, at: 5 }], 5).items[0]!.state).toBe('open')
    expect(clerk_azimuth_query('Azimut, combien de ventes ?')).toBe('combien de ventes ?')
    expect(clerk_azimuth_query('the azimuth of the antenna')).toBeNull()
  })

  test('finds a point through a translation saved with the phrase', () => {
    const analysis = clerk_analyze(
      { goal: '', minutes: 30, items: [{ key: 'p', title: 'Money', hints: 'budget', critical: false }] },
      [{ id: 's', speaker_id: 1, text: 'الميزانية زادت\nThe budget went up', at: 10 }],
      10,
    )
    expect(analysis.items[0]!.state).toBe('covered')
  })

  test('wake words match the browser', () => {
    for (const text of ['Hey Anis, budget?', 'يا أنيس شنو بقا', 'a sweet with anis in it', 'Anis'])
      expect(clerk_wake_query(text)).toBe(browser.wakeQuery(text))
  })
})

describe('clerk_due_alerts', () => {
  const open_brief: clerk_brief = {
    goal: '',
    minutes: 30,
    items: [
      { key: 'a', title: 'Budget review', hints: '', critical: true },
      { key: 'b', title: 'Roadmap dates', hints: '', critical: false },
    ],
  }
  const analysis = clerk_analyze(open_brief, [], 0)

  test('agrees with the browser on which alerts are due', () => {
    for (const elapsed of [0, 900, 1379, 1380, 1500, 1799, 1800, 2400]) {
      const server = clerk_due_alerts(open_brief, analysis, elapsed).map((alert) => [alert.kind, alert.severity, alert.title, alert.text])
      const client = browser
        .dueNudges(browser_brief(open_brief), browser.analyze(browser_brief(open_brief), [], {}, 0), elapsed)
        .map((nudge: { kind: string; tone: string; title: string; text: string }) => [nudge.kind, nudge.tone, nudge.title, nudge.text])
      expect(server).toEqual(client)
    }
  })

  test('goal_open: a card for each open goal from seven minutes before the end, critical first', () => {
    expect(clerk_due_alerts(open_brief, analysis, 23 * 60 - 1)).toEqual([])
    const alerts = clerk_due_alerts({ ...open_brief, items: [...open_brief.items].reverse() }, { ...analysis, items: [...analysis.items].reverse() }, 23 * 60)
    expect(alerts.map((alert) => [alert.item_keys, alert.severity, alert.title, alert.minutes_left, alert.text])).toEqual([
      [['a'], 'alert', '7 minutes left', 7, '“Budget review” is still open. It is marked critical.'],
      [['b'], 'warn', '7 minutes left', 7, '“Roadmap dates” is still open.'],
    ])
    expect(alerts[0]!.goals).toEqual([{ goal_id: 'a', title: 'Budget review', state: 'open' }])
    // Past the end, a goal still open (added late, or a late start of the agents) still gets its card.
    expect(clerk_due_alerts(open_brief, analysis, 40 * 60)[0]).toMatchObject({ title: 'Planned time is over', minutes_left: 0 })
  })

  test('each goal once, and never a touched or covered one', () => {
    expect(clerk_due_alerts(open_brief, analysis, 25 * 60, new Set(['a'])).map((alert) => alert.item_keys)).toEqual([['b']])
    const moved = { ...analysis, items: analysis.items.map((item, index) => ({ ...item, state: index ? ('covered' as const) : ('touched' as const) })) }
    expect(clerk_due_alerts(open_brief, moved, 25 * 60)).toEqual([])
  })

  test('no clock, no planned time or no points: nothing', () => {
    expect(clerk_due_alerts(open_brief, analysis, null)).toEqual([])
    expect(clerk_due_alerts({ ...open_brief, minutes: 0 }, analysis, 2000)).toEqual([])
    expect(clerk_due_alerts({ ...open_brief, items: [] }, clerk_analyze({ ...open_brief, items: [] }, [], 0), 2000)).toEqual([])
  })
})

describe('clerk_tally: counting run by run gives the same coverage as reading everything', () => {
  // A long meeting: many speakers, the points coming back again and again.
  const lines = [
    'the budget costs went up again',
    'spending on the cloud doubled',
    'we need a hiring plan for the mobile team',
    'le lancement du produit reste en mars',
    'something else entirely, the coffee machine',
    'Anis, did we cover the budget?',
    'release date for the product launch',
    'more hiring on the mobile side of the team',
  ]
  const long: clerk_segment[] = Array.from({ length: 600 }, (_, i) => ({ id: `s${i}`, speaker_id: 1 + (i % 5), text: lines[(i * 7) % lines.length]!, at: i * 3 }))

  test('in pieces of any size', () => {
    const whole = clerk_analyze(brief, long, 1800)
    for (const size of [1, 7, 50, 599]) {
      let progress = clerk_tally(brief, [])
      for (let start = 0; start < long.length; start += size) progress = clerk_tally(brief, long.slice(start, start + size), progress)
      expect(clerk_result(brief, progress, 1800)).toEqual(whole)
    }
  })

  test('bounded lists keep the first id, the latest ones and the same states', () => {
    let progress = clerk_tally(brief, [], undefined, { span_ids: 50, hit_ats: 200 })
    for (let start = 0; start < long.length; start += 40) progress = clerk_tally(brief, long.slice(start, start + 40), progress, { span_ids: 50, hit_ats: 200 })
    const bounded = clerk_result(brief, progress, 1800)
    const whole = clerk_analyze(brief, long, 1800)
    expect(bounded.items.map((item) => [item.state, item.hits, item.speakers, item.recent, item.first_at, item.last_at])).toEqual(
      whole.items.map((item) => [item.state, item.hits, item.speakers, item.recent, item.first_at, item.last_at]),
    )
    expect(bounded.items.map((item) => item.span_ids)).toEqual(whole.items.map((item) => (item.span_ids.length > 50 ? [item.span_ids[0]!, ...item.span_ids.slice(-49)] : item.span_ids)))
  })

  test('a new title or hint starts the count over; the critical flag does not', () => {
    const progress = clerk_tally(brief, long.slice(0, 100))
    const renamed = { ...brief, items: brief.items.map((item, index) => (index === 1 ? { ...item, title: 'Recruitment' } : item)) }
    expect(clerk_tally(renamed, [], progress)).toEqual(clerk_tally(renamed, []))
    const flagged = { ...brief, items: brief.items.map((item) => ({ ...item, critical: !item.critical })) }
    expect(clerk_tally(flagged, [], progress).tallies).toEqual(progress.tallies)
  })
})

describe('the LDS catchup (book §11)', () => {
  const lds: clerk_brief = {
    goal: '',
    minutes: 50,
    items: [
      { key: 'deploy', title: 'Deployment on-prem in Morocco', hints: 'déploiement, on-prem, maroc', critical: false },
      { key: 'bridge', title: 'Bridge of +75', hints: 'bridge, 75', critical: false },
      { key: 'test', title: 'Microintégré test on 20 Nov', hints: 'microintégré, 20 novembre', critical: false },
      { key: 'dora', title: 'DORA, GDPR, NIS2 alignment', hints: 'DORA, GDPR, NIS2', critical: false },
      { key: 'fx', title: 'FX risks the CFO validated', hints: 'change, FX, couverture', critical: true },
    ],
  }
  const said: clerk_segment[] = [
    { id: 'a', speaker_id: 1, text: 'Le déploiement se fait au Maroc.', at: 60 },
    { id: 'b', speaker_id: 2, text: 'On garde le bridge à 75.', at: 120 },
    { id: 'c', speaker_id: 3, text: 'Le test Microintégré est le 20 novembre.', at: 180 },
    { id: 'd', speaker_id: 4, text: 'Il reste DORA.', at: 240 },
  ]

  test('one span covers each goal, and FX gets the card at seven minutes left, with no model', () => {
    const analysis = clerk_analyze(lds, said, 43 * 60)
    expect(analysis.items.map((item) => [item.key, item.state, item.span_ids])).toEqual([
      ['deploy', 'covered', ['a']],
      ['bridge', 'covered', ['b']],
      ['test', 'covered', ['c']],
      ['dora', 'covered', ['d']],
      ['fx', 'open', []],
    ])
    expect(clerk_due_alerts(lds, analysis, 43 * 60).map((alert) => [alert.item_keys, alert.minutes_left])).toEqual([[['fx'], 7]])
  })
})
