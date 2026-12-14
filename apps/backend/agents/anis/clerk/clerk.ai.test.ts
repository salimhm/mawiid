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

  test('a point is covered by two phrases from two people, and cites them', () => {
    const analysis = clerk_analyze(brief, transcript, 700)
    const budget = analysis.items[0]!
    expect(budget.state).toBe('covered')
    expect(budget.span_ids).toEqual(['s1', 's2'])
  })

  test('a question to Anis is not meeting content', () => {
    const only_question = clerk_analyze(brief, [{ id: 'q', speaker_id: 1, text: 'Anis, did we cover the budget review?', at: 5 }], 5)
    expect(only_question.items[0]!.state).toBe('open')
  })

  test('a question to Azimuth is not meeting content either', () => {
    for (const text of ['Azimuth, what was the budget review in Q3?', 'Hey Azimut, budget review?', 'أزيموت شحال budget review'])
      expect(clerk_analyze(brief, [{ id: 'q', speaker_id: 1, text, at: 5 }], 5).items[0]!.state).toBe('open')
    expect(clerk_azimuth_query('Azimut, combien de ventes ?')).toBe('combien de ventes ?')
    expect(clerk_azimuth_query('the azimuth of the antenna')).toBeNull()
  })

  test('finds a point through a translation saved with the phrase', () => {
    const analysis = clerk_analyze(
      { goal: '', minutes: 30, items: [{ key: 'p', title: 'Budget', hints: '', critical: false }] },
      [{ id: 's', speaker_id: 1, text: 'الميزانية زادت\nThe budget went up', at: 10 }],
      10,
    )
    expect(analysis.items[0]!.state).toBe('touched')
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
    for (const elapsed of [0, 899, 900, 1499, 1500, 1799, 1800, 2400]) {
      const server = clerk_due_alerts(open_brief, analysis, elapsed).map((alert) => [alert.kind, alert.severity, alert.title, alert.text])
      const client = browser
        .dueNudges(browser_brief(open_brief), browser.analyze(browser_brief(open_brief), [], {}, 0), elapsed)
        .map((nudge: { kind: string; tone: string; title: string; text: string }) => [nudge.kind, nudge.tone, nudge.title, nudge.text])
      expect(server).toEqual(client)
    }
  })

  test('closing: five minutes before the end, every open point by key, critical first', () => {
    const [alert] = clerk_due_alerts(open_brief, analysis, 25 * 60)
    expect(alert).toMatchObject({ kind: 'closing', severity: 'alert', title: '5 minutes left', item_keys: ['a', 'b'], minutes_left: 5 })
    expect(alert!.text).toBe('Still open: “Budget review” and “Roadmap dates”. Marked critical: “Budget review”.')
    expect(alert!.goals).toEqual([
      { goal_id: 'a', title: 'Budget review', state: 'open' },
      { goal_id: 'b', title: 'Roadmap dates', state: 'open' },
    ])
  })

  test('each kind fires once', () => {
    expect(clerk_due_alerts(open_brief, analysis, 25 * 60, { closing: true })).toEqual([])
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

  test('bounded lists keep the latest ids and the same states', () => {
    let progress = clerk_tally(brief, [], undefined, { span_ids: 50, hit_ats: 200 })
    for (let start = 0; start < long.length; start += 40) progress = clerk_tally(brief, long.slice(start, start + 40), progress, { span_ids: 50, hit_ats: 200 })
    const bounded = clerk_result(brief, progress, 1800)
    const whole = clerk_analyze(brief, long, 1800)
    expect(bounded.items.map((item) => [item.state, item.hits, item.speakers, item.recent, item.first_at, item.last_at])).toEqual(
      whole.items.map((item) => [item.state, item.hits, item.speakers, item.recent, item.first_at, item.last_at]),
    )
    expect(bounded.items.map((item) => item.span_ids)).toEqual(whole.items.map((item) => item.span_ids.slice(-50)))
  })

  test('a new title or hint starts the count over; the critical flag does not', () => {
    const progress = clerk_tally(brief, long.slice(0, 100))
    const renamed = { ...brief, items: brief.items.map((item, index) => (index === 1 ? { ...item, title: 'Recruitment' } : item)) }
    expect(clerk_tally(renamed, [], progress)).toEqual(clerk_tally(renamed, []))
    const flagged = { ...brief, items: brief.items.map((item) => ({ ...item, critical: !item.critical })) }
    expect(clerk_tally(flagged, [], progress).tallies).toEqual(progress.tallies)
  })
})
