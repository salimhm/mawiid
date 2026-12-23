import { createTool } from '@voltagent/core'
import { adel_pack_clauses } from '@agents/adel/pack/pack.ai'
import { dto_tool_policy } from '@agents/tools/adel_tool/policy.dto.tool'
import { lib_tool_check_context } from '@agents/tools/utils'

// Adel's only model-facing tool (guideline §7.2): the clauses of the loaded packs that name the
// detectors that hit. Read only. The model can pick a clause_id from this list and nothing
// else: the clause check drops any other (red line 7). Packs come from the context.
export const tool_policy_list_clauses = createTool({
  name: 'policy_list_clauses',
  description: 'The clauses of the loaded compliance packs that these detectors point at, each with its clause_id, host_line and severity.',
  parameters: dto_tool_policy.list_clauses,
  execute: async ({ detector_ids }, options) => {
    const context = await lib_tool_check_context(options, 'policy_list_clauses')
    if (!context.success) return context
    const clauses = adel_pack_clauses(context.adel_packs ?? [], detector_ids).map((clause) => ({
      clause_id: clause.clause_id,
      ...(clause.title ? { title: clause.title } : {}),
      host_line: clause.host_line,
      severity: clause.severity,
      pack_id: clause.pack_id,
      pack_version: clause.pack_version,
    }))
    return { success: true, clauses }
  },
})
