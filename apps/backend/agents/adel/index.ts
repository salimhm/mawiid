import type { type_ai_agent_run } from '@agents/constant/types'
import { lib_tenant_id } from '@lib/tenant.lib'
import { adel_detect_run } from '@agents/adel/detect/detect.ai'
import { adel_flag_by_rules, adel_flag_drafts } from '@agents/adel/flag/flag.ai'
import { adel_pack_selection, type adel_pack_loaded } from '@agents/adel/pack/pack.ai'

// Adel (guideline §6.2): compliance watch. He flags; he never certifies.
//   pack/      the pack loader: signed packs, read only (red line 9).
//   packs/     the draft packs (gdpr, dora, nis2) until Sagin approves the content.
//   detect/    the detectors, rules and no model.
//   flag/      hits to flags: candidate clauses, the clause check, the rules fallback.
//   explainer/ the host-facing line, written by Qwen3 (profile adel_explainer).
//   adel.run.ai.ts   one room's new phrases: detect, explain, check, save, audit.
//   adel-loop.ai.ts  the agents service loop: reads the room streams, sends mawiid.adel.v1.
// The agents service (src/agents.ts) runs the loop. agent_adel is the entry the watch
// workflow (workflow/watch.ts) calls for one span.
export { create_adel_loop, adel_deliver } from '@agents/adel/adel-loop.ai'
export { adel_pack_selection } from '@agents/adel/pack/pack.ai'

let adel_packs: Promise<adel_pack_loaded[]> | null = null

// One finished span, outside a room's vault: the detectors and the rules only, no model call
// and nothing saved (the agents service loop saves flags). The text lists the clauses the span
// raises, without the sensitive value.
export const agent_adel: type_ai_agent_run = async ({ tenant_id, meeting_id, text }) => {
  if (tenant_id !== lib_tenant_id()) return { text: 'Adel cannot watch another company.' }
  adel_packs ??= adel_pack_selection()
  let packs: adel_pack_loaded[]
  try {
    packs = await adel_packs
  } catch (error) {
    adel_packs = null
    return { text: `Adel is off: the packs could not load (${(error as { code?: string })?.code ?? 'error'}).` }
  }
  const drafts = adel_flag_drafts(adel_detect_run([{ span_id: meeting_id, text }]), packs)
  if (!drafts.length) return { text: 'No flag.' }
  return {
    text: drafts
      .map((draft) => {
        const flag = adel_flag_by_rules(draft)
        return `${flag.severity}: ${flag.clause_id} (${flag.pack_id} ${flag.pack_version}). ${flag.note}`
      })
      .join('\n'),
  }
}
