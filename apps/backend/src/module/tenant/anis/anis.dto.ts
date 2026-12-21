import { t } from 'elysia'

export const anis_brief_max_items = 12

export const dto_schema_anis_agenda_item = t.Object({
  room_agenda_item_key: t.String({ description: 'The id the browser gave the point. Stable across edits.' }),
  room_agenda_item_title: t.String(),
  room_agenda_item_hints: t.String(),
  room_agenda_item_critical: t.Boolean(),
  room_agenda_item_position: t.Integer(),
  room_agenda_item_state: t.String({ description: '`open`, `touched` or `covered`, written by the Clerk.' }),
  room_agenda_item_hits: t.Integer(),
  room_agenda_item_covered_span_ids: t.Array(t.String(), { description: 'transcript_segment_id of the phrases about this point.' }),
  room_agenda_item_covered_at: t.Nullable(t.Date()),
})

export const dto_schema_anis_alert = t.Object({
  anis_alert_id: t.Integer(),
  kind: t.String({ description: '`goal_open`: a goal still open 7 minutes before the planned end. Once per goal and meeting. Older meetings may have `halfway`, `closing` or `overtime`.' }),
  severity: t.String({ description: '`warn` or `alert`.' }),
  title: t.String(),
  text: t.String(),
  item_keys: t.Array(t.String()),
  minutes_left: t.Nullable(t.Integer()),
  created_at: t.Date(),
})

export const dto_schema_anis_brief = t.Object({
  room_uid: t.String({ format: 'uuid' }),
  room_brief_goal: t.String(),
  room_brief_minutes: t.Integer(),
  room_brief_version: t.Integer(),
  updated_at: t.Date(),
  items: t.Array(dto_schema_anis_agenda_item),
  alerts: t.Array(dto_schema_anis_alert, { description: "The Clerk's alerts so far. Host only: empty for other members." }),
  evidence: t.Optional(
    t.Array(
      t.Object({
        item_key: t.String(),
        span_id: t.String(),
        cue: t.Nullable(t.String({ description: 'The cue heard, as typed. Null when the cues changed since.' })),
        text: t.String(),
      }),
      { description: 'For each covered point, the phrase that covered it. On reads only.' },
    ),
  ),
})

const dto_anis_brief_item_body = t.Object({
  room_agenda_item_key: t.String({ minLength: 1, maxLength: 32, pattern: '^[A-Za-z0-9_-]+$' }),
  room_agenda_item_title: t.String({ minLength: 1, maxLength: 80 }),
  room_agenda_item_hints: t.Optional(t.String({ maxLength: 160 })),
  room_agenda_item_critical: t.Optional(t.Boolean()),
})

export const dto_schema_anis_answer = t.Object({
  question_id: t.Optional(t.String()),
  answer: t.String(),
  span_ids: t.Array(t.String()),
  covered: t.Array(t.Object({ goal_id: t.String(), span_ids: t.Array(t.String()) })),
  uncovered: t.Array(t.Object({ goal_id: t.String(), title: t.String(), evidence: t.String() })),
  not_sure: t.Array(
    t.Object({
      point: t.String(),
      reason: t.String({
        description:
          'A sentence, or a code: `model_unavailable` (the model is down or too slow; covered and uncovered are the Clerk\'s) or `needs_azimuth` (the question needs company data), `citation` (nothing in this meeting backs the claim) or `schema` (the model did not answer in the expected form).',
      }),
    }),
  ),
})

export const dto_schema_anis_question = t.Object({
  anis_question_uid: t.String(),
  status: t.String({ description: '`pending`, `answered` or `failed` (not_sure, with the reason).' }),
  answer: t.Nullable(dto_schema_anis_answer),
  created_at: t.Date(),
  answered_at: t.Nullable(t.Date()),
})

const dto_recap_line = t.Object({ text: t.String({ minLength: 1, maxLength: 300 }), span_ids: t.Array(t.String(), { maxItems: 20 }) })

export const dto_schema_anis_recap = t.Object({
  meeting_id: t.String(),
  tenant_id: t.String(),
  summary: t.Array(t.Object({ text: t.String(), span_ids: t.Array(t.String()) })),
  decisions: t.Array(t.Object({ text: t.String(), span_ids: t.Array(t.String()), status: t.String() })),
  action_items: t.Array(
    t.Object({
      key: t.String(),
      text: t.String(),
      proposed_owner: t.Nullable(t.Integer()),
      due: t.Nullable(t.String()),
      status: t.String(),
      span_ids: t.Array(t.String()),
    }),
  ),
  uncovered_goals: t.Array(t.Object({ goal_id: t.String(), title: t.String() })),
  contributors: t.Array(t.Object({ speaker_label: t.String(), roster_user_id: t.Integer() })),
  dropped_lines: t.Optional(t.Integer({ description: 'Lines Scribe wrote that no phrase of the meeting backs: left out.' })),
})

export const dto_schema_anis_recap_view = t.Object({
  room_uid: t.String(),
  status: t.String({ description: '`none` (no recap), `pending` (Scribe is drafting), `draft`, `confirmed` or `discarded`.' }),
  recap_draft_version: t.Nullable(t.Integer()),
  can_confirm: t.Boolean({ description: 'True for the host while the recap is a draft.' }),
  recap: t.Nullable(dto_schema_anis_recap),
  confirmed_at: t.Nullable(t.Date()),
  people: t.Record(t.String(), t.String(), { description: 'Display names of the owners and contributors, by user_id.' }),
})

export const dto_anis = {
  recap_find: {
    detail: {
      tags: ['Anis'],
      summary: "Read the meeting's recap (room members)",
      description:
        'The host sees the draft and can confirm it. Other members see the recap only once the host has confirmed it (red line 6: Anis proposes, a person confirms).',
    },
    query: t.Object({ room_uid: t.String({ format: 'uuid' }) }),
    response: { 200: t.Object({ data: dto_schema_anis_recap_view }) },
  },

  recap_export: {
    detail: {
      tags: ['Anis'],
      summary: 'Export the confirmed recap as Markdown (room members)',
      description: 'Only once the host has confirmed the recap: 409 `recap-not-confirmed` before. Audited (`anis.recap.export`).',
    },
    query: t.Object({ room_uid: t.String({ format: 'uuid' }) }),
    response: { 200: t.Object({ data: t.Object({ file_name: t.String(), markdown: t.String() }) }) },
  },

  meetings: {
    detail: {
      tags: ['Anis'],
      summary: 'My meetings: the meetings I joined, with their recap status',
      description:
        'Newest visit first. Each meeting is read from its own vault behind the membership check: rooms you were removed or banned from, and deleted rooms, are left out. `recap_status` is that of GET /anis/recap for you (`none`, `pending`, `draft`, `confirmed`, `discarded`); `can_export` is true once the host confirmed. `private_agenda` counts the points of your own private agenda (null when you had none). No meeting content.',
    },
    query: t.Object({
      page: t.Optional(t.Numeric({ minimum: 1, maximum: 100000, multipleOf: 1, default: 1 })),
      take: t.Optional(t.Numeric({ minimum: 1, maximum: 50, multipleOf: 1, default: 20 })),
    }),
    response: {
      200: t.Object({
        rows: t.Number(),
        pages: t.Number(),
        page: t.Number(),
        take: t.Number(),
        data: t.Array(
          t.Object({
            room_uid: t.String({ format: 'uuid' }),
            room_title: t.String(),
            room_status: t.String(),
            room_started_at: t.Nullable(t.Date()),
            room_closed_at: t.Nullable(t.Date()),
            expires_at: t.Nullable(t.Date({ description: 'When the meeting and its recap are deleted: 90 days after it ended.' })),
            visited_at: t.Date({ description: 'When you last joined it.' }),
            room_member_role: t.String(),
            recap_status: t.String(),
            can_confirm: t.Boolean(),
            can_export: t.Boolean(),
            private_agenda: t.Nullable(t.Object({ covered: t.Integer(), total: t.Integer() })),
          }),
        ),
      }),
    },
  },

  recap_confirm: {
    detail: {
      tags: ['Anis'],
      summary: 'Confirm, edit or discard the recap draft (host only)',
      description:
        'Pass the version you reviewed. Edited lines keep only span_ids of this meeting, and a line left with none is refused (422 `recap-unbacked-line`); action items are those of the draft, by key; owners must be room members. Action items left out, or with `keep: false`, are discarded. 409 `recap-changed` if the draft changed since.',
    },
    body: t.Object({
      room_uid: t.String({ format: 'uuid' }),
      decision: t.UnionEnum(['confirm', 'discard']),
      recap_draft_version: t.Integer(),
      summary: t.Optional(t.Array(dto_recap_line, { maxItems: 40 })),
      decisions: t.Optional(t.Array(dto_recap_line, { maxItems: 40 })),
      action_items: t.Optional(
        t.Array(
          t.Object({
            key: t.String({ maxLength: 16 }),
            text: t.String({ minLength: 1, maxLength: 300 }),
            proposed_owner: t.Nullable(t.Integer()),
            due: t.Nullable(t.String({ maxLength: 40 })),
            keep: t.Boolean(),
          }),
          { maxItems: 40 },
        ),
      ),
    }),
    response: { 200: t.Object({ data: dto_schema_anis_recap_view }) },
  },

  ask: {
    detail: {
      tags: ['Anis'],
      summary: 'Ask Anis a question about the meeting (room members)',
      description:
        'Saves the question and queues it for Anis Voice in the agents service. The answer comes to the asker only on `mawiid.anis.v1` (`anis.answer`), and from `GET /anis/ask`. 503 `agents-unavailable` when Anis Voice is not running: the panel then answers from what it heard.',
    },
    body: t.Object({
      room_uid: t.String({ format: 'uuid' }),
      question: t.String({ minLength: 2, maxLength: 500 }),
      transcript_segment_ids: t.Optional(
        t.Array(t.String({ minLength: 1, maxLength: 64 }), {
          maxItems: 20,
          description: 'Your own phrases the question was spoken in (push-to-talk). They are not counted as agenda coverage, and are left out of answers and the recap.',
        }),
      ),
    }),
    response: { 200: t.Object({ data: dto_schema_anis_question }) },
  },

  cues: {
    detail: {
      tags: ['Anis'],
      summary: 'Cue words Anis proposes for one agenda point',
      description:
        'For anyone writing an agenda, before the meeting (no `room_uid`) or in it (`room_uid`, members only). Nothing is saved: the cues you keep are saved with the agenda. 503 `agents-unavailable` when the model does not answer.',
    },
    body: t.Object({
      title: t.String({ minLength: 2, maxLength: 80, pattern: '\\S' }),
      goal: t.Optional(t.String({ maxLength: 200 })),
      kept: t.Optional(t.String({ maxLength: 160, description: 'The cues the point already has: they are not proposed again.' })),
      room_uid: t.Optional(t.String({ format: 'uuid' })),
    }),
    response: { 200: t.Object({ data: t.Object({ cues: t.Array(t.String()) }) }) },
  },

  ask_find: {
    detail: {
      tags: ['Anis'],
      summary: 'Read the answer to one of your questions',
      description: 'Only the person who asked can read it.',
    },
    query: t.Object({ room_uid: t.String({ format: 'uuid' }), anis_question_uid: t.String({ format: 'uuid' }) }),
    response: { 200: t.Object({ data: dto_schema_anis_question }) },
  },

  brief_update: {
    detail: {
      tags: ['Anis'],
      summary: 'Save the brief of a meeting (host only)',
      description:
        "Replaces the host's brief for the room: goal, planned minutes and agenda points, in order. Points are matched by `room_agenda_item_key`, so the Clerk keeps their state across edits; points left out are removed. Refused once the room is closed.",
    },
    body: t.Object({
      room_uid: t.String({ format: 'uuid' }),
      room_brief_goal: t.Optional(t.String({ maxLength: 200 })),
      room_brief_minutes: t.Integer({ minimum: 1, maximum: 600 }),
      items: t.Array(dto_anis_brief_item_body, { maxItems: anis_brief_max_items }),
    }),
    response: { 200: t.Object({ data: dto_schema_anis_brief }) },
  },

  private_brief_update: {
    detail: {
      tags: ['Anis'],
      summary: 'Save your private agenda for a meeting (members other than the host)',
      description:
        "Your own goal, planned minutes and points, in the same shape as the host's brief. Only you can read it: it is not in `GET /anis/brief`, the host's alerts or the shared recap. The Clerk follows it on the server and alerts you only. The host writes the shared brief with `PUT /anis/brief` instead (403). Refused once the room is closed.",
    },
    body: t.Object({
      room_uid: t.String({ format: 'uuid' }),
      room_brief_goal: t.Optional(t.String({ maxLength: 200 })),
      room_brief_minutes: t.Integer({ minimum: 1, maximum: 600 }),
      items: t.Array(dto_anis_brief_item_body, { maxItems: anis_brief_max_items }),
    }),
    response: { 200: t.Object({ data: dto_schema_anis_brief }) },
  },

  private_brief_find: {
    detail: {
      tags: ['Anis'],
      summary: 'Read your private agenda for a meeting',
      description: "Your points with the Clerk's states and your alerts. `data` is null when you have none. Nobody else can read it, the host included.",
    },
    query: t.Object({ room_uid: t.String({ format: 'uuid' }) }),
    response: { 200: t.Object({ data: t.Nullable(dto_schema_anis_brief) }) },
  },

  brief_find: {
    detail: {
      tags: ['Anis'],
      summary: 'Read the brief of a meeting (room members)',
      description: 'The brief and the state of each point as the Clerk last saw it. `data` is null when the host has not written one.',
    },
    query: t.Object({ room_uid: t.String({ format: 'uuid' }) }),
    response: { 200: t.Object({ data: t.Nullable(dto_schema_anis_brief) }) },
  },
}
