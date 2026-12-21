import type { type_ai_agent_run } from '@agents/constant/types';
import { ai_model_id } from '@agents/registery';
import { anis_voice_reply } from '@agents/anis/voice/anis-voice.run.ai';
import { create_database_client } from '@db/client.db';
import { create_redis_client } from '@storage/redis.storage';
import { lib_error } from '@lib/error.lib';
import { lib_tenant_id } from '@lib/tenant.lib';
import { service_room_route } from '@module/main/participants/room-route.service';
import { service_vault_migration } from '@module/main/vault/vault-migration.service';
import { ai_audit_append } from '@ai/audit.ai';
import { ai_error_name } from '@ai/log.ai';
import { ai_metrics } from '@ai/metrics.ai';

// Anis (guideline §6.1): three parts.
//   clerk/   rules, no model: goal coverage and the "X min left, goal open" alert to the host.
//   voice/   live questions, answered by Qwen3 with the meeting_* tools (tools/anis_tool).
//   cues/    cue words proposed while an agenda is written; the person keeps the ones they want.
//   scribe/  the recap draft after the room ends, confirmed by the host.
// The agents service (src/agents.ts) runs the three loops below. agent_anis is the entry
// the workflow (workflow/index.ts) calls when the router picks Anis.
export { create_clerk_loop } from '@agents/anis/clerk/clerk-loop.ai';
export { clerk_deliver } from '@agents/anis/clerk/clerk-deliver.ai';
export { create_cues_loop } from '@agents/anis/cues/anis-cues-loop.ai';
export { create_voice_loop } from '@agents/anis/voice/anis-voice-loop.ai';
export { create_scribe_loop } from '@agents/anis/scribe/anis-scribe-loop.ai';

let anis_clients: { database: ReturnType<typeof create_database_client>; redis: ReturnType<typeof create_redis_client> } | null = null;

function anis_client() {
  anis_clients ??= { database: create_database_client(), redis: create_redis_client() };
  return anis_clients;
}

// The answer as one line of text, for the workflow's { text } result. The full shape (covered
// and uncovered goals, span ids) is what POST /anis/ask returns.
function anis_text(answer: Awaited<ReturnType<typeof anis_voice_reply>>['answer']): string {
  if (answer.answer) return answer.answer;
  const code = answer.not_sure[0]?.reason;
  if (code === 'needs_azimuth') return 'That needs company data. Anis only knows this meeting: ask Azimuth.';
  if (code === 'citation') return 'Nothing said in this meeting backs an answer.';
  if (code === 'schema') return 'Anis could not write a proper answer. Ask again.';
  if (code === 'model_unavailable') {
    const lists = answer.uncovered.length || answer.covered.length ? ` ${anis_text({ ...answer, not_sure: [] })}` : '';
    return `Anis cannot write an answer right now.${lists}`;
  }
  if (answer.uncovered.length) return `Still open: ${answer.uncovered.map((goal) => `“${goal.title}”`).join(', ')}.`;
  if (answer.covered.length) return 'Every goal on the agenda has been discussed.';
  return answer.not_sure[0]?.reason ?? 'Anis is not sure.';
}

// meeting_id is the room uid. The question is answered from that room's vault only.
export const agent_anis: type_ai_agent_run = async ({ tenant_id, meeting_id, text }) => {
  // Every AI record carries this install's tenant (architecture §8): another tenant's meeting is never read.
  if (tenant_id !== lib_tenant_id()) return { text: 'Anis cannot answer for another company.' };
  const { database, redis } = anis_client();
  let vault: Awaited<ReturnType<typeof service_room_route.find>>;
  try {
    vault = await service_room_route.find(meeting_id, database, redis);
  } catch (error) {
    if (error === lib_error.room_not_found) return { text: 'Anis could not find this meeting.' };
    throw error;
  }
  return await service_vault_migration.run(meeting_id, database, async () => {
    const room = await vault.room.findFirst({ where: { room_uid: meeting_id } });
    if (!room) return { text: 'Anis could not find this meeting.' };
    const reply = await anis_voice_reply({ vault, room, database, redis }, text, { user_id: null });
    if (!reply.result.success) {
      // Ids, the reason and the error's name only (red line 11).
      console.error('Anis Voice failed', meeting_id, reply.result.reason, ai_error_name(reply.result.error));
    }
    await vault.$transaction(async (transaction) => {
      // Counts and timing only, never the prompt body (red line 11).
      await transaction.aiUsage.create({
        data: {
          tenant_id,
          room_id: room.room_id,
          user_id: null,
          ai_usage_agent: 'anis',
          ai_usage_profile: 'anis_voice',
          ai_usage_model: ai_model_id(),
          ai_usage_tokens_in: reply.result.success ? reply.result.tokens_in : 0,
          ai_usage_tokens_out: reply.result.success ? reply.result.tokens_out : 0,
          ai_usage_latency_ms: reply.latency_ms,
          ai_usage_outcome: reply.outcome,
        },
      });
      await ai_audit_append(transaction, {
        room_id: room.room_id,
        room_uid: meeting_id,
        user_id: null,
        agent: 'anis',
        action: 'anis.answer',
        metadata: { source: 'workflow', outcome: reply.outcome, dropped: reply.dropped, span_ids: reply.answer.span_ids.length },
      });
    });
    ai_metrics.voice_answer(reply.outcome, reply.latency_ms);
    return { text: anis_text(reply.answer) };
  });
};
