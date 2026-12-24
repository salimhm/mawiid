import {
  AccessToken,
  AgentDispatchClient,
  type AgentDispatch,
  DataPacket_Kind,
  RoomAgentDispatch,
  RoomServiceClient,
  ServerError,
  TrackSource,
  WebhookReceiver,
  type ParticipantPermission,
} from 'livekit-server-sdk'
import { room_attribute } from '@contracts/room'
import { lib_error } from '@lib/error.lib'

const api_key = process.env.LIVEKIT_API_KEY!
const api_secret = process.env.LIVEKIT_API_SECRET!
const translator_agent = process.env.LIVEKIT_TRANSLATOR_AGENT || 'mawiid-translator'
export const lib_livekit_translator_agent = translator_agent
// Read on each call, so a setting made after this module loaded (tests) still applies.
const translator_wait_ms = () => Number(process.env.LIVEKIT_TRANSLATOR_WAIT_MS) || 5000
const translator_poll_ms = 250
const encoder = new TextEncoder()

export const lib_livekit_room = new RoomServiceClient(process.env.LIVEKIT_URL!, api_key, api_secret)
export const lib_livekit_dispatch = new AgentDispatchClient(process.env.LIVEKIT_URL!, api_key, api_secret)
export const lib_livekit_webhook = new WebhookReceiver(api_key, api_secret)

export const lib_livekit_track_source: Record<string, TrackSource> = {
  camera: TrackSource.CAMERA,
  microphone: TrackSource.MICROPHONE,
  screen_share: TrackSource.SCREEN_SHARE,
  screen_share_audio: TrackSource.SCREEN_SHARE_AUDIO,
}

const lib_livekit_sources: Record<string, TrackSource[]> = {
  host: [TrackSource.CAMERA, TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO],
  moderator: [TrackSource.CAMERA, TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO],
  member: [TrackSource.CAMERA, TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE],
  viewer: [],
}

export function lib_livekit_identity(user_id: number) {
  return `user_${user_id}`
}

export function lib_livekit_user_id(identity: string) {
  const match = /^user_(\d+)$/.exec(identity)
  return match ? Number(match[1]) : null
}

export function lib_livekit_permission(role: string): Partial<ParticipantPermission> {
  const sources = lib_livekit_sources[role] ?? []
  return {
    canSubscribe: true,
    canPublish: sources.length > 0,
    canPublishData: true,
    canPublishSources: sources,
    canUpdateMetadata: false,
  }
}

export async function lib_livekit_call<result>(call: () => Promise<result>): Promise<result | null> {
  try {
    return await call()
  } catch (error) {
    if (error instanceof ServerError && (error.status === 404 || error.code === 'not_found')) return null
    console.error('LiveKit call failed', error)
    throw lib_error.livekit_unavailable
  }
}

export async function lib_livekit_token(
  room_uid: string,
  user: { user_id: number; user_name: string; user_language: string },
  role: string,
) {
  const sources = lib_livekit_sources[role] ?? []
  const token = new AccessToken(api_key, api_secret, {
    identity: lib_livekit_identity(user.user_id),
    name: user.user_name,
    ttl: process.env.LIVEKIT_TOKEN_TTL || '5m',
    attributes: {
      [room_attribute.user_id]: String(user.user_id),
      [room_attribute.role]: role,
      [room_attribute.language]: user.user_language,
    },
  })
  token.addGrant({
    roomJoin: true,
    room: room_uid,
    canSubscribe: true,
    canPublish: sources.length > 0,
    canPublishSources: sources.length > 0 ? sources : undefined,
    canPublishData: true,
    canUpdateOwnMetadata: false,
  })
  return await token.toJwt()
}

export async function lib_livekit_ensure(room: {
  room_uid: string
  room_max_participants: number
  room_metadata: string
}) {
  const rooms = await lib_livekit_call(() => lib_livekit_room.listRooms([room.room_uid]))
  const existing = rooms?.[0]
  if (existing) return existing
  return await lib_livekit_call(() =>
    lib_livekit_room.createRoom({
      name: room.room_uid,
      emptyTimeout: 300,
      departureTimeout: 20,
      // People are capped by room_max_participants in room.service join; the extra seat is the
      // caption agent's, so it never takes a person's place (it can be dispatched at any time).
      maxParticipants: room.room_max_participants > 0 ? room.room_max_participants + 1 : 0,
      metadata: room.room_metadata,
      // Agents mode: the caption worker joins at room start so Anis has a transcript to read.
      // Otherwise the translator joins only when someone turns captions on (lib_livekit_translator_start).
      agents: lib_livekit_agents_mode() ? [lib_livekit_translator(room.room_uid)] : undefined,
    }),
  )
}

// Agents mode (guideline §8.1 step 2, §8.2): the AI agents (Anis) work from the saved transcript,
// so the caption worker is dispatched when the room starts and, told {agents: true}, transcribes
// and saves speech even while nobody has captions on. Captions still reach only those who turn
// them on. MAWIID_AGENTS_MODE=0 turns it off: speech is then transcribed only while someone has
// captions on, and Anis hears nothing otherwise.
export function lib_livekit_agents_mode() {
  return process.env.MAWIID_AGENTS_MODE !== '0'
}

export function lib_livekit_translator(room_uid: string) {
  const metadata = lib_livekit_agents_mode() ? { room_uid, agents: true } : { room_uid }
  return new RoomAgentDispatch({ agentName: translator_agent, metadata: JSON.stringify(metadata) })
}

async function lib_livekit_translator_dispatch(room_uid: string) {
  const dispatches = await lib_livekit_call(() => lib_livekit_dispatch.listDispatch(room_uid))
  return dispatches?.filter((dispatch) => dispatch.agentName === translator_agent) ?? []
}

// livekit.JobStatus: JS_SUCCESS = 2 and JS_FAILED = 3 mean the job is over (the SDK does not export the enum).
const job_status_ended = new Set([2, 3])

function lib_livekit_translator_running(dispatch: AgentDispatch) {
  return dispatch.state?.jobs.some((job) => !job_status_ended.has(job.state?.status ?? 0)) ?? false
}

// A worker took this dispatch once, and that job is over (it finished or the worker crashed):
// LiveKit will not start it again, so it has to be replaced.
function lib_livekit_translator_ended(dispatch: AgentDispatch) {
  return (dispatch.state?.jobs.length ?? 0) > 0 && !lib_livekit_translator_running(dispatch)
}

// LiveKit accepts a dispatch even when no worker is registered under the agent name, and then holds it
// with no job: no error, no captions. So after dispatching, wait for a worker to take the job and fail
// loudly if none does.
async function lib_livekit_translator_wait(room_uid: string, dispatch_id: string) {
  const deadline = Date.now() + translator_wait_ms()
  while (true) {
    const dispatch = (await lib_livekit_translator_dispatch(room_uid)).find((item) => item.id === dispatch_id)
    if (dispatch && lib_livekit_translator_running(dispatch)) return dispatch
    if (Date.now() >= deadline) return null
    await Bun.sleep(translator_poll_ms)
  }
}

export async function lib_livekit_translator_start(room_uid: string) {
  const rooms = await lib_livekit_call(() => lib_livekit_room.listRooms([room_uid]))
  if (!rooms?.length) return null
  let [existing] = await lib_livekit_translator_dispatch(room_uid)
  if (existing && lib_livekit_translator_running(existing)) return existing
  if (existing && lib_livekit_translator_ended(existing)) {
    await lib_livekit_translator_stop(room_uid)
    existing = undefined
  }
  // An existing dispatch with no job yet may be one a concurrent request just made: wait on it.
  const dispatch =
    existing ??
    (await lib_livekit_call(() => {
      const request = lib_livekit_translator(room_uid)
      return lib_livekit_dispatch.createDispatch(room_uid, request.agentName, { metadata: request.metadata })
    }))
  if (!dispatch) return null
  const running = await lib_livekit_translator_wait(room_uid, dispatch.id)
  if (running) return running
  // Remove the dispatch nobody took, so the next attempt starts clean instead of finding it and waiting again.
  await lib_livekit_call(() => lib_livekit_dispatch.deleteDispatch(dispatch.id, room_uid))
  console.error(
    `No AI worker took the "${translator_agent}" dispatch for room ${room_uid} within ${translator_wait_ms()} ms.`,
    'Check that the worker is running and that its LIVEKIT_TRANSLATOR_AGENT matches the backend.',
  )
  throw lib_error.translator_unavailable
}

// livekit.ParticipantInfo.Kind.AGENT (the SDK does not export the enum).
const participant_kind_agent = 4

export function lib_livekit_is_agent(participant: { kind?: number } | undefined) {
  return participant?.kind === participant_kind_agent
}

// The people in the room who have their captions on (agents excluded).
export async function lib_livekit_captioned(room_uid: string) {
  const participants = await lib_livekit_call(() => lib_livekit_room.listParticipants(room_uid))
  return (participants ?? []).filter(
    (participant) => !lib_livekit_is_agent(participant) && participant.attributes[room_attribute.translation_enabled] === 'true',
  )
}

export async function lib_livekit_translator_stop(room_uid: string) {
  const dispatches = await lib_livekit_translator_dispatch(room_uid)
  await Promise.all(
    dispatches.map((dispatch) => lib_livekit_call(() => lib_livekit_dispatch.deleteDispatch(dispatch.id, room_uid))),
  )
}

export async function lib_livekit_broadcast(room_uid: string, topic: string, event: unknown, identities?: string[]) {
  return await lib_livekit_call(async () => {
    try {
      return await lib_livekit_room.sendData(room_uid, encoder.encode(JSON.stringify(event)), DataPacket_Kind.RELIABLE, {
        topic,
        destinationIdentities: identities,
      })
    } catch (error) {
      // LiveKit answers 503 "no response from servers" when no node hosts the room: it has
      // closed (the recap events come after the meeting). Nobody is there to receive it, so
      // it is the same as not found. A LiveKit that is down fails to connect instead.
      if (error instanceof ServerError && error.status === 503 && /no response from servers/i.test(error.message)) return null
      throw error
    }
  })
}

export async function lib_livekit_participant(room_uid: string, user_id: number) {
  return await lib_livekit_call(() => lib_livekit_room.getParticipant(room_uid, lib_livekit_identity(user_id)))
}

export async function lib_livekit_role(room_uid: string, user_id: number, role: string) {
  return await lib_livekit_call(() =>
    lib_livekit_room.updateParticipant(room_uid, lib_livekit_identity(user_id), {
      attributes: { [room_attribute.role]: role },
      permission: lib_livekit_permission(role),
    }),
  )
}

export async function lib_livekit_remove(room_uid: string, user_id: number) {
  return await lib_livekit_call(() =>
    lib_livekit_room.removeParticipant(room_uid, lib_livekit_identity(user_id), {
      revokeTokenTs: BigInt(Math.floor(Date.now() / 1000)),
    }),
  )
}
