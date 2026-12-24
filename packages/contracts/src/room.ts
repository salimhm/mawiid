export const room_topic = {
  message: 'mawiid.message.v1',
  moderation: 'mawiid.moderation.v1',
  typing: 'mawiid.typing.v1',
  reaction: 'mawiid.reaction.v1',
  transcription: 'lk.transcription',
  translation: 'mawiid.translation.v1',
  // {"level": 0..3, "reduced": bool}: the AI worker reduced captions to keep up with the load.
  caption_status: 'mawiid.captions.status.v1',
  // Anis (AI agents guideline §8.5): sent by the agents service, to the host only.
  anis: 'mawiid.anis.v1',
  // Adel (AI agents guideline §8.5): flags, sent by the agents service to the host and moderators.
  adel: 'mawiid.adel.v1',
  azimuth: 'mawiid.azimuth.v1',
} as const

export const room_attribute = {
  user_id: 'mawiid.user_id',
  role: 'mawiid.role',
  language: 'mawiid.language',
  spoken_language: 'mawiid.spoken_language',
  translation_enabled: 'mawiid.translation_enabled',
  hand_raised: 'mawiid.hand_raised',
} as const

export const room_caption_attribute = {
  segment_id: 'lk.segment_id',
  track_id: 'lk.transcribed_track_id',
  final: 'lk.transcription_final',
  language: 'mawiid.language',
} as const

export const room_socket_event = {
  knock: 'room.knock',
  admitted: 'room.admitted',
  timer: 'room.timer',
} as const

export const room_signal_limit = {
  typing_interval_ms: 3000,
  typing_expire_ms: 5000,
  reaction_interval_ms: 250,
  reaction_max_length: 16,
  payload_max_bytes: 1024,
} as const

export type type_room_socket_type = (typeof room_socket_event)[keyof typeof room_socket_event]

export type type_room_socket_envelope<data = unknown> = {
  type: string
  version: 1
  data: data
  sent_at: string
}

export type type_room_event_knock = {
  room_uid: string
  user_id: number
  user_name: string
}

export type type_room_event_admitted = {
  room_uid: string
}

export type type_room_event_timer = {
  room_uid: string
  room_started_at: string | null
  room_elapsed_ms: number | null
}

export type type_room_event_typing = {
  type: 'typing'
  typing: boolean
}

export type type_room_event_reaction = {
  type: 'reaction'
  reaction_id: string
  reaction: string
}

export type type_room_event_moderation =
  | { type: 'participant.muted'; room_uid: string; track_source: string }
  | { type: 'participant.unmute_requested'; room_uid: string; track_source: string }
  | { type: 'participant.role_changed'; room_uid: string; room_member_role: string }
  // No AI worker could run captions: the backend switched this person's captions off.
  | { type: 'captions.unavailable'; room_uid: string }

export type type_room_event_message = {
  type: 'message.created'
  room_uid: string
  message_id: number
  user_id: number
  recipient_user_id: number | null
  message_client_id: string
  message_text: string
  created_at: string
}

// Room stream (Redis Streams, key room:{room_uid}:events), read by the agents service with one
// consumer group per agent. Ids and timings only: agents read the text from the room's vault,
// so no meeting content is copied into Redis. Delivery is at least once: a retried transcript
// batch appends its segments again, so consumers dedupe on transcript_segment_id.
export const room_stream_event = {
  transcript_segment: 'transcript.segment',
  room_closed: 'room.closed',
  // The transcript is final: the grace period after room.closed is over (guideline §8.1).
  room_sealed: 'room.sealed',
  anis_question: 'anis.question',
  azimuth_question: 'azimuth.question',
} as const

export type type_room_stream_type = (typeof room_stream_event)[keyof typeof room_stream_event]

export type type_room_stream_transcript_segment = {
  room_uid: string
  transcript_id: number
  transcript_segment_id: string
  user_id: number
  transcript_language: string
  transcript_started_ms: number
  transcript_ended_ms: number
}

// The transcript is sealed at transcript_sealed_at (closed_at + grace period): the backend
// accepts the worker's last batches until then and refuses later ones.
// A question for Anis Voice. The text is in the vault (anis_question), not in Redis.
export type type_room_stream_anis_question = {
  room_uid: string
  anis_question_uid: string
  user_id: number
}

export type type_room_stream_azimuth_question = {
  room_uid: string
  azimuth_query_uid: string
  user_id: number
}

export type type_room_stream_room_closed = {
  room_uid: string
  room_close_reason: string
  room_closed_at: string
  transcript_sealed_at: string
}

export type type_room_stream_room_sealed = {
  room_uid: string
  transcript_sealed_at: string
}

// mawiid.anis.v1. Flat events with a type, like the other LiveKit topics; clients trust them
// only when the server sent them (no participant).
export type type_anis_state = 'open' | 'touched' | 'covered'

export type type_room_event_anis_alert = {
  type: 'anis.alert'
  room_uid: string
  anis_alert_id: number
  kind: 'goal_open'
  severity: 'warn' | 'alert'
  title: string
  text: string
  item_keys: string[]
  // The goal the card is about: one per card.
  goals: { goal_id: string; title: string; state: 'open' | 'touched' }[]
  minutes_left: number | null
  created_at: string
  // About the recipient's own private agenda (sent to them only), not the meeting's brief.
  private?: true
}

// The Clerk's view of each point after a change. Keys and counts only: titles are the host's.
// private: the recipient's own private agenda, sent to them only.
export type type_room_event_anis_items = {
  type: 'anis.items'
  room_uid: string
  items: { key: string; state: type_anis_state; hits: number }[]
  private?: true
}

// Codes Anis Voice puts in not_sure.reason (the page writes the sentence):
//   model_unavailable: the model is down or too slow; covered and uncovered are the Clerk's.
//   needs_azimuth: the question needs company data, which Anis does not read.
//   citation: nothing in this meeting backs the claim, so it was left out.
//   schema: the model did not answer in the expected form.
export type type_anis_reason_code = 'model_unavailable' | 'needs_azimuth' | 'citation' | 'schema'

// Anis Voice's answer, to the asker only. Every claim cites a span_id (transcript_segment_id)
// or a goal_id (agenda item key) that the Citation Check found in this meeting.
export type type_anis_answer = {
  question_id: string
  // May be empty when the list (covered, uncovered) is the answer (architecture §5.1).
  answer: string
  span_ids: string[]
  covered: { goal_id: string; span_ids: string[] }[]
  uncovered: { goal_id: string; title: string; evidence: 'no covering span' }[]
  not_sure: { point: string; reason: string }[]
}

export type type_room_event_anis_answer = {
  type: 'anis.answer'
  room_uid: string
  anis_question_uid: string
  status: 'answered' | 'failed'
} & type_anis_answer

// Scribe's recap draft (guideline §6.1). Every line cites span_ids (transcript_segment_id).
// Contributors come from the roster joined with who spoke, never from a guess by voice.
// There is no sentiment field.
export type type_anis_recap = {
  meeting_id: string
  tenant_id: string
  summary: { text: string; span_ids: string[] }[]
  decisions: { text: string; span_ids: string[]; status: 'proposed' }[]
  action_items: { key: string; text: string; proposed_owner: number | null; due: string | null; status: 'proposed' | 'confirmed' | 'discarded'; span_ids: string[] }[]
  uncovered_goals: { goal_id: string; title: string }[]
  contributors: { speaker_label: string; roster_user_id: number }[]
  // Lines Scribe wrote that no phrase backs: left out, and counted for the host.
  dropped_lines?: number
}

// To the host: a recap draft is ready to review (ids and counts only; the recap comes over HTTP).
export type type_room_event_anis_recap = {
  type: 'anis.recap'
  room_uid: string
  status: 'draft' | 'confirmed' | 'discarded'
  recap_draft_version: number
}

export type type_room_event_anis =
  | type_room_event_anis_alert
  | type_room_event_anis_items
  | type_room_event_anis_answer
  | type_room_event_anis_recap

// mawiid.adel.v1. Adel flags; he never certifies (architecture red line 4): the statement is
// fixed and certification is always false. Every flag cites a clause_id of a loaded pack
// version, and its evidence is phrases of this meeting (span_id = transcript_segment_id). The
// note never repeats the sensitive value.
export type type_adel_flag_shape = {
  flag_id: string
  pack_id: string
  pack_version: string
  clause_id: string
  severity: 'info' | 'watch' | 'high'
  evidence: { span_ids: string[] }
  statement: 'this pack flags this clause'
  note: string
  certification: false
}

export type type_room_event_adel_flag = {
  type: 'adel.flag'
  room_uid: string
  // Which detector hit, for the panel's icon: card, iban, secret, health_terms_fr...
  detector_id: string
  created_at: string
  // About the recipient's own question to Anis or Azimuth: sent to them only.
  private?: true
} & type_adel_flag_shape

// Sent to the host and moderators when no pack could be loaded (book §7.2): Adel watches
// nothing in this room and writes no flags until a good pack is loaded.
export type type_room_event_adel_pack = {
  type: 'adel.pack'
  room_uid: string
  state: 'not_loaded'
  // Why: adel-pack-signature-invalid, adel-pack-missing...
  code: string
  text: 'pack not loaded'
}

export type type_room_event_adel = type_room_event_adel_flag | type_room_event_adel_pack

export type type_azimuth_refusal = 'no_view' | 'no_grant' | 'cap' | 'pack_block' | 'not_sure' | 'gate_unconfigured'

export type type_azimuth_answer = {
  question_id?: string
  answer: string
  view_id: string | null
  grant_id: string | null
  query_id: string | null
  row_count: number
  masked_columns: string[]
  span: 'none'
  refusal: type_azimuth_refusal | null
}

export type type_room_event_azimuth_answer = {
  type: 'azimuth.answer'
  room_uid: string
  azimuth_query_uid: string
  status: 'answered' | 'failed'
  view_title: string | null
} & type_azimuth_answer
