import { t } from 'elysia'

const dto_schema_worker = t.Object({
  agent_name: t.String(),
  worker_id: t.String(),
  active_rooms: t.Integer(),
  last_seen_ms: t.Integer({ description: 'Milliseconds since this worker last reported.' }),
})

export const dto_worker = {
  heartbeat: {
    detail: {
      tags: ['Worker'],
      summary: 'Report that an AI worker is alive (AI worker only)',
      description:
        'Sent by each AI translation worker about every 30 seconds with `Authorization: Bearer <INTERNAL_SERVICE_TOKEN>`. `matched` is false when the worker registered under a different agent name than the one the backend dispatches (`LIVEKIT_TRANSLATOR_AGENT`): LiveKit would never send it a room.',
    },
    body: t.Object({
      agent_name: t.String({ minLength: 1, maxLength: 128 }),
      worker_id: t.String({ minLength: 1, maxLength: 128 }),
      active_rooms: t.Integer({ minimum: 0, maximum: 100000 }),
    }),
    response: t.Object({
      data: t.Object({ matched: t.Boolean(), backend_agent_name: t.String() }),
    }),
  },
  health: {
    detail: {
      tags: ['Worker'],
      summary: 'Whether a caption worker is alive (internal)',
      description:
        'Needs `Authorization: Bearer <INTERNAL_SERVICE_TOKEN>`. Answers 200 when at least one worker with the backend agent name reported recently, 503 otherwise. `other_agents` lists live workers registered under another name, the usual cause of missing captions.',
    },
    response: {
      200: t.Object({
        data: t.Object({
          healthy: t.Boolean(),
          agent_name: t.String(),
          workers: t.Array(dto_schema_worker),
          other_agents: t.Array(t.String()),
        }),
      }),
      503: t.Object({
        data: t.Object({
          healthy: t.Boolean(),
          agent_name: t.String(),
          workers: t.Array(dto_schema_worker),
          other_agents: t.Array(t.String()),
        }),
      }),
    },
  },
}
