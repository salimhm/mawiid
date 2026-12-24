import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { AgentDispatch, Room } from 'livekit-server-sdk'

process.env.LIVEKIT_URL ||= 'http://localhost:7880'
process.env.LIVEKIT_API_KEY ||= 'devkey'
process.env.LIVEKIT_API_SECRET ||= 'secret'
process.env.LIVEKIT_TRANSLATOR_WAIT_MS = '300'

const lib = await import('@lib/livekit.lib')
const { lib_error } = await import('@lib/error.lib')

const room_uid = '00000000-0000-4000-8000-000000000001'
const agent_name = process.env.LIVEKIT_TRANSLATOR_AGENT || 'mawiid-translator'

const list_rooms = spyOn(lib.lib_livekit_room, 'listRooms')
const create_room = spyOn(lib.lib_livekit_room, 'createRoom')
const list_dispatch = spyOn(lib.lib_livekit_dispatch, 'listDispatch')
const create_dispatch = spyOn(lib.lib_livekit_dispatch, 'createDispatch')
const delete_dispatch = spyOn(lib.lib_livekit_dispatch, 'deleteDispatch')

// status: undefined = no job yet, 1 = JS_RUNNING, 3 = JS_FAILED.
function dispatch(id: string, agentName: string, status?: number) {
  const jobs = status === undefined ? [] : [{ id: `AJ_${id}`, state: { status } }]
  return new AgentDispatch({ id, agentName, room: room_uid, state: { jobs } } as never)
}

afterEach(() => {
  for (const spy of [list_rooms, create_room, list_dispatch, create_dispatch, delete_dispatch]) spy.mockReset()
  delete process.env.MAWIID_AGENTS_MODE
})

describe('lib_livekit_translator_start', () => {
  test('dispatches the translator and waits for a worker to take it', async () => {
    list_rooms.mockResolvedValue([new Room({ name: room_uid })])
    list_dispatch.mockResolvedValueOnce([]).mockResolvedValueOnce([dispatch('AD_1', agent_name, 1)])
    create_dispatch.mockResolvedValue(dispatch('AD_1', agent_name))

    const started = await lib.lib_livekit_translator_start(room_uid)

    // Agents mode is on by default: the worker transcribes for Anis even without captions.
    expect(create_dispatch).toHaveBeenCalledWith(room_uid, agent_name, { metadata: JSON.stringify({ room_uid, agents: true }) })
    expect(started?.id).toBe('AD_1')
  })

  test('without agents mode the worker is told only the room', async () => {
    process.env.MAWIID_AGENTS_MODE = '0'
    list_rooms.mockResolvedValue([new Room({ name: room_uid })])
    list_dispatch.mockResolvedValueOnce([]).mockResolvedValueOnce([dispatch('AD_1', agent_name, 1)])
    create_dispatch.mockResolvedValue(dispatch('AD_1', agent_name))

    const started = await lib.lib_livekit_translator_start(room_uid)

    expect(create_dispatch).toHaveBeenCalledWith(room_uid, agent_name, { metadata: JSON.stringify({ room_uid }) })
    expect(started?.id).toBe('AD_1')
  })

  test('keeps the running translator instead of adding a second one', async () => {
    list_rooms.mockResolvedValue([new Room({ name: room_uid })])
    list_dispatch.mockResolvedValue([dispatch('AD_1', agent_name, 1)])

    await lib.lib_livekit_translator_start(room_uid)

    expect(create_dispatch).not.toHaveBeenCalled()
  })

  test('fails loudly and clears the dispatch when no worker takes it', async () => {
    list_rooms.mockResolvedValue([new Room({ name: room_uid })])
    list_dispatch.mockResolvedValue([dispatch('AD_1', agent_name)])
    delete_dispatch.mockResolvedValue()

    await expect(lib.lib_livekit_translator_start(room_uid)).rejects.toBe(lib_error.translator_unavailable)

    expect(create_dispatch).not.toHaveBeenCalled()
    expect(delete_dispatch).toHaveBeenCalledWith('AD_1', room_uid)
  })

  test('replaces a dispatch whose job ended (the worker crashed) with a new one', async () => {
    list_rooms.mockResolvedValue([new Room({ name: room_uid })])
    list_dispatch
      .mockResolvedValueOnce([dispatch('AD_1', agent_name, 3)])
      .mockResolvedValueOnce([dispatch('AD_1', agent_name, 3)])
      .mockResolvedValue([dispatch('AD_2', agent_name, 1)])
    delete_dispatch.mockResolvedValue()
    create_dispatch.mockResolvedValue(dispatch('AD_2', agent_name))

    const started = await lib.lib_livekit_translator_start(room_uid)

    expect(delete_dispatch).toHaveBeenCalledWith('AD_1', room_uid)
    expect(create_dispatch).toHaveBeenCalledTimes(1)
    expect(started?.id).toBe('AD_2')
  })

  test('waits for the first join when nobody is in the room yet', async () => {
    list_rooms.mockResolvedValue([])

    expect(await lib.lib_livekit_translator_start(room_uid)).toBeNull()
    expect(create_dispatch).not.toHaveBeenCalled()
  })
})

describe('lib_livekit_translator_stop', () => {
  test('removes only translator dispatches', async () => {
    list_dispatch.mockResolvedValue([dispatch('AD_1', agent_name), dispatch('AD_2', 'other-agent')])
    delete_dispatch.mockResolvedValue()

    await lib.lib_livekit_translator_stop(room_uid)

    expect(delete_dispatch).toHaveBeenCalledTimes(1)
    expect(delete_dispatch).toHaveBeenCalledWith('AD_1', room_uid)
  })
})

describe('lib_livekit_ensure', () => {
  test('without agents mode: the room is created without the translator, with a spare seat for it', async () => {
    process.env.MAWIID_AGENTS_MODE = '0'
    list_rooms.mockResolvedValue([])
    create_room.mockResolvedValue(new Room({ name: room_uid }))

    await lib.lib_livekit_ensure({ room_uid, room_max_participants: 12, room_metadata: '{}' })

    const [options] = create_room.mock.calls[0] ?? []
    // The translator joins only when someone turns captions on, through the checked dispatch.
    expect(options?.agents).toBeUndefined()
    // The caption agent gets a seat of its own: people keep all 12.
    expect(options?.maxParticipants).toBe(13)
  })

  test('agents mode: the worker joins at room start, translation on or not (guideline §8.1)', async () => {
    list_rooms.mockResolvedValue([])
    create_room.mockResolvedValue(new Room({ name: room_uid }))

    await lib.lib_livekit_ensure({ room_uid, room_max_participants: 12, room_metadata: '{}' })

    const [options] = create_room.mock.calls[0]!
    expect(options?.agents?.map((agent) => [agent.agentName, JSON.parse(agent.metadata)])).toEqual([[agent_name, { room_uid, agents: true }]])
    expect(options?.maxParticipants).toBe(13)
  })
})
