import { describe, expect, it } from 'bun:test'
import { addCue, analyze, answerFromServer, briefFromServer, briefToServer, dueNudges, nudgeFromServer, nudgeKey, withEvidence, withServerStates } from './anis'
import { createRoomSignal, ROOM_TOPIC } from '../services/roomSignal'

const brief = {
  goal: '',
  minutes: 30,
  items: [
    { id: 'p1', title: 'Budget review of Q1', hints: 'costs', critical: true },
    { id: 'p2', title: 'Roadmap dates', hints: '', critical: false },
  ],
}
const heard = [{ id: 's1', speaker: 'A', speakerId: 1, text: 'The Q1 budget review first', at: 10 }]

describe('withServerStates', () => {
  it('shows the further of the page and server states', () => {
    const local = analyze(brief, heard, {}, 10)
    expect(local.items.map((item) => item.state)).toEqual(['touched', 'open'])

    const merged = withServerStates(local, { p1: { state: 'covered', hits: 3 }, p2: { state: 'open', hits: 0 } })

    expect(merged.items.map((item) => item.state)).toEqual(['covered', 'open'])
    expect(merged.items[0].hits).toBe(3)
    expect(merged.criticalOpen).toEqual([])
    expect(merged.progress).toBe(0.5)
  })

  it('never moves a point back, and a manual mark wins', () => {
    const local = analyze(brief, heard, { p2: 'open' }, 10)
    const merged = withServerStates(local, { p1: { state: 'open', hits: 0 }, p2: { state: 'covered', hits: 4 } }, { p2: 'open' })
    expect(merged.items.map((item) => item.state)).toEqual(['touched', 'open'])
  })

  it('no server states: the page analysis as is', () => {
    const local = analyze(brief, heard, {}, 10)
    expect(withServerStates(local, {})).toBe(local)
  })
})

describe('server brief', () => {
  it('round-trips through the API shape', () => {
    expect(briefFromServer({ ...briefToServer('r', brief), items: briefToServer('r', brief).items })).toEqual(brief)
  })

  it('turns a server alert into a nudge', () => {
    expect(nudgeFromServer({ kind: 'goal_open', severity: 'alert', title: '5 minutes left', text: 'Still open', item_keys: ['p1'] })).toEqual({
      kind: 'goal_open',
      tone: 'alert',
      title: '5 minutes left',
      text: 'Still open',
      items: ['p1'],
      fromServer: true,
    })
  })
})

describe('mawiid.anis.v1 in createRoomSignal', () => {
  function fakeRoom() {
    const handlers = {}
    return {
      handlers,
      on: (event, handler) => { handlers[event] = handler },
      off: () => {},
      localParticipant: { publishData: async () => {} },
    }
  }
  const encode = (value) => new TextEncoder().encode(JSON.stringify(value))
  const alert = {
    type: 'anis.alert',
    room_uid: 'r',
    anis_alert_id: 1,
    kind: 'goal_open',
    severity: 'alert',
    title: '5 minutes left',
    text: 'Still open',
    item_keys: ['p1'],
    minutes_left: 5,
    created_at: '2026-12-08T10:25:00.000Z',
  }

  it('accepts alerts and states from the server only', () => {
    const room = fakeRoom()
    const received = []
    createRoomSignal(room, { onAnis: (event) => received.push(event.type) })
    const onData = room.handlers.dataReceived

    onData(encode(alert), undefined, 0, ROOM_TOPIC.anis)
    onData(encode({ type: 'anis.items', room_uid: 'r', items: [{ key: 'p1', state: 'covered', hits: 3 }] }), undefined, 0, ROOM_TOPIC.anis)
    // A participant cannot fake an alert, and malformed events are dropped.
    onData(encode(alert), { identity: 'user_9' }, 0, ROOM_TOPIC.anis)
    onData(encode({ ...alert, kind: 'whatever' }), undefined, 0, ROOM_TOPIC.anis)
    onData(encode({ type: 'anis.items', room_uid: 'r', items: [{ key: 'p1', state: 'done' }] }), undefined, 0, ROOM_TOPIC.anis)

    expect(received).toEqual(['anis.alert', 'anis.items'])
  })
})

describe('answerFromServer', () => {
  it('quotes the cited phrases this page heard, and links the points', () => {
    const entry = answerFromServer(
      { answer: 'Yes, costs are fine.', span_ids: ['s1', 'gone'], covered: [{ goal_id: 'p1', span_ids: ['s1'] }], uncovered: [{ goal_id: 'p2' }], not_sure: [] },
      heard,
    )
    expect(entry).toEqual({
      text: 'Yes, costs are fine.',
      itemIds: ['p1', 'p2'],
      quotes: [{ id: 's1', speaker: 'A', at: 10, text: 'The Q1 budget review first' }],
      notSure: [],
      fromServer: true,
    })
  })

  it('no answer: the reason, never a guess', () => {
    const entry = answerFromServer({ answer: '', span_ids: [], covered: [], uncovered: [], not_sure: [{ point: 'the question', reason: 'Anis took too long.' }] })
    expect(entry.text).toBe('Anis took too long.')
    expect(entry.notSure).toEqual([])
  })

  it('the model is down: the coverage the server tracks, in words', () => {
    const down = { answer: '', span_ids: [], not_sure: [{ point: 'the question', reason: 'model_unavailable' }] }
    const entry = answerFromServer({ ...down, covered: [{ goal_id: 'p1', span_ids: ['s1'] }], uncovered: [{ goal_id: 'p2', title: 'Hiring' }] })
    expect(entry.text).toBe("I can't write an answer right now, but here is the agenda. Not covered yet: Hiring. Covered: 1 of 2.")
    expect(entry.itemIds).toEqual(['p1', 'p2'])
    expect(entry.notSure).toEqual([])
    expect(answerFromServer({ ...down, covered: [], uncovered: [] }).text).toBe("I can't write an answer right now. Ask again in a moment.")
  })

  it('company data: a sentence, not the code', () => {
    const entry = answerFromServer({ answer: '', span_ids: [], covered: [], uncovered: [], not_sure: [{ point: 'the question', reason: 'needs_azimuth' }] })
    expect(entry.text).toContain('Azimuth')
    expect(entry.text).not.toContain('needs_azimuth')
  })

  it('accepts the answer event on the topic', () => {
    const room = { handlers: {}, on(event, handler) { this.handlers[event] = handler }, off() {}, localParticipant: { publishData: async () => {} } }
    const received = []
    createRoomSignal(room, { onAnis: (event) => received.push(event.type) })
    room.handlers.dataReceived(
      new TextEncoder().encode(JSON.stringify({ type: 'anis.answer', room_uid: 'r', anis_question_uid: 'q', status: 'answered', answer: 'Yes', span_ids: [], covered: [], uncovered: [], not_sure: [] })),
      undefined,
      0,
      ROOM_TOPIC.anis,
    )
    expect(received).toEqual(['anis.answer'])
  })
})

describe('dueNudges', () => {
  it('a card for each open point from seven minutes left, critical first, once', () => {
    const analysis = analyze(brief, [], {}, 0)
    expect(dueNudges(brief, analysis, 23 * 60 - 1)).toEqual([])
    expect(dueNudges(brief, analysis, 23 * 60).map((entry) => [entry.items, entry.tone, entry.title])).toEqual([
      [['p1'], 'alert', '7 minutes left'],
      [['p2'], 'warn', '7 minutes left'],
    ])
    expect(dueNudges(brief, analysis, 23 * 60, { [nudgeKey('p1')]: true }).map((entry) => entry.items)).toEqual([['p2']])
    expect(dueNudges(brief, analyze(brief, [{ ...heard[0], text: 'Costs went up' }], {}, 0), 23 * 60).map((entry) => entry.items)).toEqual([['p2']])
  })
})

describe('reasons from the server', () => {
  it('a claim nothing backs names its point', () => {
    const entry = answerFromServer({ answer: 'Yes.', span_ids: [], covered: [], uncovered: [], not_sure: [{ point: 'Budget', reason: 'citation' }] })
    expect(entry.notSure).toEqual(['nothing said in this meeting backs “Budget”.'])
  })
})

describe('what covered a point', () => {
  it('names the cue as typed, or takes it from the server when this page did not hear it', () => {
    const local = analyze(brief, [{ ...heard[0], text: 'The Costs doubled' }], {}, 10)
    expect(local.items[0].cue).toBe('costs')
    const server = withServerStates(analyze(brief, [], {}, 10), { p1: { state: 'covered', hits: 1 } })
    expect(withEvidence(server, [{ item_key: 'p1', cue: 'costs', text: 'Costs went up' }]).items[0]).toMatchObject({ cue: 'costs', evidence: 'Costs went up' })
  })
})

describe('addCue', () => {
  it('adds a cue once, and stops when the field is full', () => {
    expect(addCue('', 'cost')).toBe('cost')
    expect(addCue('cost, ', 'coût')).toBe('cost, coût')
    expect(addCue('Coût', 'cout')).toBe('Coût')
    const full = 'x'.repeat(155)
    expect(addCue(full, 'price')).toBe(full)
  })
})
