import { t } from 'elysia'

// Adel's flag (guideline §6.2 flag shape). statement and certification are fixed: Adel flags,
// he never certifies (red line 4).
export const dto_schema_adel_flag = t.Object({
  type: t.Literal('adel.flag'),
  room_uid: t.String({ format: 'uuid' }),
  detector_id: t.String({ description: 'The detector that hit: card, iban, email, phone, ma_cin, secret, health_terms_fr...' }),
  created_at: t.String({ description: 'ISO time the flag was saved.' }),
  flag_id: t.String(),
  pack_id: t.String({ description: 'pack.gdpr, pack.dora, pack.nis2 or pack.custom.<tenant>.' }),
  pack_version: t.String(),
  clause_id: t.String({ description: 'A clause of that pack version.' }),
  severity: t.UnionEnum(['info', 'watch', 'high']),
  evidence: t.Object({ span_ids: t.Array(t.String(), { description: 'transcript_segment_id of the phrases.' }) }),
  statement: t.Literal('this pack flags this clause'),
  note: t.String({ description: 'One line for the host. Never the sensitive value.' }),
  certification: t.Literal(false),
})

export const dto_adel = {
  flag_find: {
    detail: {
      tags: ['Adel'],
      summary: "Read Adel's flags of a meeting (host and moderators)",
      description: 'Every flag Adel raised in this meeting, oldest first. The same events arrive live on mawiid.adel.v1.',
    },
    query: t.Object({ room_uid: t.String({ format: 'uuid' }) }),
    response: { 200: t.Object({ data: t.Array(dto_schema_adel_flag) }) },
  },
}
