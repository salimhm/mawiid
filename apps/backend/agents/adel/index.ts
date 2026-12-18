import type { type_ai_agent_input, type_ai_agent_run } from '@agents/constant/types'
import { ai_model_id } from '@agents/registery'
import { create_database_client } from '@db/client.db'
import { create_redis_client } from '@storage/redis.storage'
import { lib_tenant_id } from '@lib/tenant.lib'
import { adel_pack_selection, type adel_pack_loaded } from '@agents/adel/pack/pack.ai'
import { adel_room_run, type adel_run_result } from '@agents/adel/adel.run.ai'
import { adel_deliver } from '@agents/adel/adel-loop.ai'
import { adel_answer, adel_answer_not_loaded } from '@agents/adel/adel.answer.ai'

// Adel (guideline §6.2): compliance watch. He flags; he never certifies.
//   pack/      the pack loader: signed packs, read only (red line 9).
//   packs/     the pilot packs from the book §12 (gdpr, dora, nis2 at 1.0.0-pilot), one at a time.
//   detect/    the detectors, rules and no model: the pack's own words, and built-in value detectors.
//   flag/      hits to flags: candidate clauses, the clause check, the rules fallback.
//   explainer/ the host-facing line, written by Qwen3 (profile adel_explainer).
//   adel.run.ai.ts   one room's new phrases: detect, explain, check, save, audit.
//   adel-loop.ai.ts  the agents service loop: reads the room streams, sends mawiid.adel.v1.
//   adel.answer.ai.ts  the answer to "are we compliant?": open flags, pack version, fixed line.
// Two ways in, one run: the agents service (src/agents.ts) runs the loop on every room stream,
// and agent_adel is the entry the watch workflow (workflow/watch.ts) calls for one phrase. Both
// go through adel_room_run, so they flag, save, audit and send the same way. agent_adel_answer
// is the entry ai_workflow (workflow/index.ts) calls when the router picks Adel.
export { create_adel_loop, adel_deliver } from '@agents/adel/adel-loop.ai'
export { adel_pack_selection } from '@agents/adel/pack/pack.ai'

let adel_packs: Promise<adel_pack_loaded[]> | null = null
let adel_clients: { database: ReturnType<typeof create_database_client>; redis: ReturnType<typeof create_redis_client> } | null = null

function adel_client() {
  adel_clients ??= { database: create_database_client(), redis: create_redis_client() }
  return adel_clients
}

// The selected pack, loaded once per process (a failed load is tried again on the next call).
async function adel_packs_get(): Promise<adel_pack_loaded[] | { code: string }> {
  adel_packs ??= adel_pack_selection()
  try {
    return await adel_packs
  } catch (error) {
    adel_packs = null
    return { code: (error as { code?: string })?.code ?? 'error' }
  }
}

// Qwen3 is used when LOCAL_LLM_* is set, as in the agents service; otherwise the rules.
function adel_model_on() {
  try {
    return Boolean(ai_model_id() && process.env.LOCAL_LLM_BASE_URL)
  } catch {
    return false
  }
}

export type adel_watch_input = type_ai_agent_input & { span_id: string }
export type adel_watch_reply = { text: string; model: string; flags: number }

// One finished phrase of a meeting, through the same run as the agents-service loop
// (adel_room_run): detectors, the Explainer on Qwen3 (or the rules), the clause check, the
// saved flag with its audit row, then mawiid.adel.v1 to the host and moderators. A phrase the
// loop already flagged is not flagged again. meeting_id is the room uid; span_id is the
// phrase's transcript_segment_id. The phrase is read from the room's vault, not from the input
// text, so a flag always points at a phrase of this meeting (evidence rule).
export async function adel_watch_span(
  input: adel_watch_input,
  clients: { database: ReturnType<typeof create_database_client>; redis: ReturnType<typeof create_redis_client> },
  options: { use_model?: boolean; deliver?: (result: adel_run_result) => Promise<unknown> } = {},
): Promise<adel_watch_reply> {
  const use_model = options.use_model ?? adel_model_on()
  const model = use_model ? ai_model_id() : 'rules'
  // Every AI record carries this install's tenant (architecture §8).
  if (input.tenant_id !== lib_tenant_id()) return { text: 'Adel cannot watch another company.', model, flags: 0 }
  if (!input.meeting_id?.trim() || !input.span_id?.trim()) return { text: 'Adel needs the meeting and the phrase id.', model, flags: 0 }
  const packs = await adel_packs_get()
  // Book §7.2: with no good pack, the host sees "pack not loaded" and Adel writes no flags.
  if (!Array.isArray(packs)) return { text: `${adel_answer_not_loaded} (${packs.code})`, model, flags: 0 }
  const result = await adel_room_run(input.meeting_id, [input.span_id], clients.database, clients.redis, { packs, use_model })
  if (!result) return { text: 'Adel could not find this meeting.', model, flags: 0 }
  if (result.flags.length) await (options.deliver ?? adel_deliver)(result)
  if (!result.flags.length) return { text: result.skipped ? 'Already flagged.' : 'No flag.', model, flags: 0 }
  return {
    // The note never holds the sensitive value, a verdict or a participant's name (flag.ai.ts).
    text: result.flags.map((flag) => `${flag.severity}: ${flag.clause_id} (${flag.pack_id} ${flag.pack_version}). ${flag.note}`).join('\n'),
    model,
    flags: result.flags.length,
  }
}

// The entry the watch workflow (workflow/watch.ts) calls for each finished phrase, as
// agent_anis is the entry ai_workflow calls for a question.
export const agent_adel = (input: adel_watch_input) => adel_watch_span(input, adel_client())

// A question the router sent to Adel (book §7.4: his name, "are we allowed", "are we compliant",
// "what did Adel flag"). meeting_id is the room uid. No model call.
export const agent_adel_answer: type_ai_agent_run = async ({ tenant_id, meeting_id }) => {
  if (tenant_id !== lib_tenant_id()) return { text: 'Adel cannot answer for another company.', model: 'rules' }
  const packs = await adel_packs_get()
  const { database, redis } = adel_client()
  const answer = await adel_answer(meeting_id, database, redis, Array.isArray(packs) ? packs : null)
  return { text: answer?.text ?? 'Adel could not find this meeting.', model: 'rules' }
}
