import { t } from 'elysia'

export const dto_schema_azimuth_answer = t.Object({
  question_id: t.Optional(t.String()),
  answer: t.String({ description: 'The sentence with every figure filled in by code, then the source line. For a refusal, the fixed sentence.' }),
  view_id: t.Nullable(t.String()),
  grant_id: t.Nullable(t.String()),
  query_id: t.Nullable(t.String({ description: 'The gate query that produced the rows. Null when the refusal came before the gate.' })),
  row_count: t.Integer(),
  masked_columns: t.Array(t.String()),
  span: t.Literal('none'),
  refusal: t.Nullable(
    t.Union([t.Literal('no_view'), t.Literal('no_grant'), t.Literal('cap'), t.Literal('pack_block'), t.Literal('not_sure'), t.Literal('gate_unconfigured')], {
      description: 'Null for an answer. A refusal is an answer too: it is shown plainly, not as an error.',
    }),
  ),
})

export const dto_schema_azimuth_query = t.Object({
  azimuth_query_uid: t.String(),
  status: t.String({ description: '`pending`, `answered` (an answer or a refusal) or `failed` (not_sure after a timeout or an error).' }),
  language: t.String({ description: '`en`, `fr` or `ar`: the language of the answer.' }),
  answer: t.Nullable(dto_schema_azimuth_answer),
  created_at: t.Date(),
  answered_at: t.Nullable(t.Date()),
})

export const dto_azimuth = {
  ask: {
    detail: {
      tags: ['Azimuth'],
      summary: 'Ask Azimuth a question about company figures (room members)',
      description:
        'Saves the question and queues it for Azimuth in the agents service. The answer comes to the asker only on `mawiid.azimuth.v1` (`azimuth.answer`), and from `GET /azimuth/ask`. With `transcript_segment_id`, the phrase must be your own. 503 `agents-unavailable` when Azimuth is not running.',
    },
    body: t.Object({
      room_uid: t.String({ format: 'uuid' }),
      question: t.String({ minLength: 2, maxLength: 500 }),
      transcript_segment_id: t.Optional(t.String({ minLength: 1, maxLength: 120 })),
    }),
    response: { 200: t.Object({ data: dto_schema_azimuth_query }) },
  },

  ask_find: {
    detail: {
      tags: ['Azimuth'],
      summary: 'Read the answer to one of your Azimuth questions',
      description: 'Only the person who asked can read it.',
    },
    query: t.Object({ room_uid: t.String({ format: 'uuid' }), azimuth_query_uid: t.String({ format: 'uuid' }) }),
    response: { 200: t.Object({ data: dto_schema_azimuth_query }) },
  },
}
