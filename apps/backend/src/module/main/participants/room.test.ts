import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { AgentDispatch, ParticipantInfo, Room } from 'livekit-server-sdk'
import { room_attribute, room_topic } from '@contracts/room'

process.env.LIVEKIT_URL ||= 'http://localhost:7880'
process.env.LIVEKIT_API_KEY ||= 'devkey'
process.env.LIVEKIT_API_SECRET ||= 'secret'
process.env.LIVEKIT_TRANSLATOR_WAIT_MS = '300'

const lib = await import('@lib/livekit.lib')
const { service_room } = await import('@module/main/participants/room.service')

const room_uid = '00000000-0000-4000-8000-000000000002'
const agent_name = process.env.LIVEKIT_TRANSLATOR_AGENT || 'mawiid-translator'

const list_rooms = spyOn(lib.lib_livekit_room, 'listRooms')
const list_participants = spyOn(lib.lib_livekit_room, 'listParticipants')
const update_participant = spyOn(lib.lib_livekit_room, 'updateParticipant')
const send_data = spyOn(lib.lib_livekit_room, 'sendData')
const list_dispatch = spyOn(lib.lib_livekit_dispatch, 'listDispatch')
const create_dispatch = spyOn(lib.lib_livekit_dispatch, 'createDispatch')
const delete_dispatch = spyOn(lib.lib_livekit_dispatch, 'deleteDispatch')
const spies = [list_rooms, list_participants, update_participant, send_data, list_dispatch, create_dispatch, delete_dispatch]

function person(identity: string, captions: boolean) {
  return new ParticipantInfo({ identity, attributes: { [room_attribute.translation_enabled]: captions ? 'true' : '' } })
}

// status: undefined = no job yet, 1 = JS_RUNNING.
function dispatch(id: string, status?: number) {
  const jobs = status === undefined ? [] : [{ id: `AJ_${id}`, state: { status } }]
  return new AgentDispatch({ id, agentName: agent_name, room: room_uid, state: { jobs } } as never)
}

afterEach(() => {
  for (const spy of spies) spy.mockReset()
})

describe('service_room.recover', () => {
  test('does nothing when nobody has captions on', async () => {
    list_participants.mockResolvedValue([person('user_1', false)])

    await service_room.recover(room_uid)

    expect(create_dispatch).not.toHaveBeenCalled()
    expect(delete_dispatch).not.toHaveBeenCalled()
  })

  test('sends a new translator when someone still has captions on', async () => {
    list_participants.mockResolvedValue([person('user_1', true), person('user_2', false)])
    list_rooms.mockResolvedValue([new Room({ name: room_uid })])
    list_dispatch
      .mockResolvedValueOnce([dispatch('AD_1', 1)])
      .mockResolvedValueOnce([])
      .mockResolvedValue([dispatch('AD_2', 1)])
    delete_dispatch.mockResolvedValue()
    create_dispatch.mockResolvedValue(dispatch('AD_2'))

    await service_room.recover(room_uid)

    expect(delete_dispatch).toHaveBeenCalledWith('AD_1', room_uid)
    expect(create_dispatch).toHaveBeenCalledTimes(1)
    expect(update_participant).not.toHaveBeenCalled()
  })

  test('switches captions off and tells those people when no worker takes the job', async () => {
    list_participants.mockResolvedValue([person('user_1', true), person('user_2', false), person('user_3', true)])
    list_rooms.mockResolvedValue([new Room({ name: room_uid })])
    list_dispatch.mockResolvedValueOnce([]).mockResolvedValue([dispatch('AD_2')])
    delete_dispatch.mockResolvedValue()
    create_dispatch.mockResolvedValue(dispatch('AD_2'))
    update_participant.mockResolvedValue(new ParticipantInfo())
    send_data.mockResolvedValue()

    await service_room.recover(room_uid)

    const off = { attributes: { [room_attribute.translation_enabled]: '' } }
    expect(update_participant.mock.calls as unknown[]).toEqual([
      [room_uid, 'user_1', off],
      [room_uid, 'user_3', off],
    ])
    const [, payload, , options] = (send_data.mock.calls[0] ?? []) as unknown[]
    expect(JSON.parse(new TextDecoder().decode(payload as Uint8Array))).toEqual({ type: 'captions.unavailable', room_uid })
    expect(options as unknown).toEqual({ topic: room_topic.moderation, destinationIdentities: ['user_1', 'user_3'] })
  })
})
