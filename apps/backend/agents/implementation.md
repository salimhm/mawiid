# AI agents: workflow (Omar)

## Implemented

- `registery/index.ts`: Qwen3 on the DGX (vLLM, OpenAI-compatible), the only model provider. Reads `LOCAL_LLM_BASE_URL`, `LOCAL_LLM_MODEL` and `LOCAL_LLM_BASE_API_KEY`.
- `workflow/router.ts`: picks the agent with no model call, in the contract's order:
  1. a name addressed (Anis or Azimuth) → that agent;
  2. agenda, goals, briefing or "did we cover" (English, French, Arabic, Darija) → Anis;
  3. a catalog term → Azimuth;
  4. else Anis.
- `workflow/index.ts`: VoltAgent workflow `ai_workflow`, for questions: `route`, then `agent` (Anis or Azimuth). It returns `{ agent, reason, text, model, latency_ms }`.
- `workflow/watch.ts`: VoltAgent workflow `ai_watch_workflow`, for Adel only. It takes one finished transcript span `{ tenant_id, meeting_id, span_id, text }`. Adel never answers questions and is never routed.
- `anis/`, `adel/`, `azimuth/`: placeholders. Each sends the text to Qwen3 as-is: no prompt, tools or output schema yet.
- `constant/types.ts`: all constants, types and schemas.

## Missing

- The real agents: prompt, tools and output schema in each placeholder.
- Calling `ai_watch_workflow` for each finished transcript span (from the transcript save or the room stream).

## How to test

- Router, with no model needed: run `bun test agents`.
- Full workflow with Qwen3: run `bun run llm:check` from `apps/backend`, with the `LOCAL_LLM_*` values filled in the root `.env`. Expected output: `[llm] completed { agent: "anis", reason: "name", text: "ok", ... }`.
