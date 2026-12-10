# AI agents: workflow (Omar)

## Implemented

- `registery/index.ts`: Qwen3 on the DGX (vLLM, OpenAI-compatible), the only model provider. Reads `LOCAL_LLM_BASE_URL`, `LOCAL_LLM_MODEL` and `LOCAL_LLM_BASE_API_KEY`. `ai_model()` builds the provider on first use (and again if the address or key changes), so tests and the HTTP backend can load it without the model configured; `ai_model_id()` gives the model name for `ai_usage`.
- `workflow/router.ts`: picks the agent with no model call, in the contract's order:
  1. a name addressed (Anis or Azimuth) → that agent;
  2. agenda, goals, briefing or "did we cover" (English, French, Arabic, Darija) → Anis;
  3. a catalog term → Azimuth;
  4. else Anis.
- `workflow/index.ts`: VoltAgent workflow `ai_workflow`, for questions: `route`, then `agent` (Anis or Azimuth). It returns `{ agent, reason, text, model, latency_ms }`.
- `workflow/watch.ts`: VoltAgent workflow `ai_watch_workflow`, for Adel only. It takes one finished transcript span `{ tenant_id, meeting_id, span_id, text }`. Adel never answers questions and is never routed.
- `adel/`, `azimuth/`: placeholders. Each sends the text to Qwen3 as-is: no prompt, tools or output schema yet.
- `constant/types.ts`: all constants, types and schemas, including Anis's output schemas (`schema_agent_anis_voice`, `schema_agent_anis_scribe`).

## Anis (Saad)

- `anis/index.ts`: `agent_anis`, the entry the workflow calls. `meeting_id` is the room uid. It refuses another tenant, answers from that room's vault only with Anis Voice and the Citation Check, and writes one `ai_usage` row and one audit row (ids and counts only). The workflow returns the answer as text; `POST /anis/ask` returns the full shape (covered and uncovered goals, span ids). It also exports the three loops the agents service (`src/agents.ts`) runs.
- `anis/clerk/`: rules, no model. Goal coverage (open, touched, covered) and the host's alerts (`halfway`, "X min left, goal open", `overtime`). Works when the model is down.
- `anis/voice/`: live questions. Prompt, agent (the `meeting_*` tools through the Tool Broker, schema-forced answer), the run (8 s from the question, then Citation Check, vault, `ai_usage`, audit) and the loop that answers questions saved by `POST /anis/ask`.
- `anis/scribe/`: the recap draft after the room ends, within 40 s, confirmed by the host.
- `anis/anis-meetings.test.ts`: French and Darija meetings end to end, with the red lines.
- `tools/anis_tool/`: the six `meeting_*` tools (agenda, goals, briefing, transcript search, roster, clock) and their inputs. The room always comes from the call context, never from the model.
- `tools/index.ts`: every model-facing tool by name (the Tool Broker's allowlist reads it). `tools/utils.ts`: the check every tool starts with (profile allowed, audited).

Shared by all three agents, in `src/ai/`: profiles (`profile.ai.ts`), Tool Broker, Citation Check, audit chain, model slots, room stream, log and metrics. The HTTP API is `src/module/tenant/anis/` (its readme has the details).

## Adel (Abdellah)

Rules first, the model only after a hit (guideline §6.2): no hit, no model call.

- `adel/pack/pack.ai.ts`: the pack loader. One JSON file per pack (`<name>.json`) with its Ed25519 signature next to it (`<name>.json.sig`, base64, over the file's exact bytes). Folder: `ADEL_PACKS_DIR` (the read-only `/packs` volume in production), else `adel/packs/`. Public key: `ADEL_PACK_PUBLIC_KEY` (PEM or base64 DER). A signature that does not verify is a hard stop; without a key, packs load unsigned in dev only. `gdpr`, `dora`, `nis2` load; `hipaa` and `hds` are hooks only and are refused. Agents only read packs (red line 9).
- `adel/packs/gdpr.json`: a **test pack** (`2026.12.0-test`) until Sagin delivers the clause ids and the signing key. No dora or nis2 content yet.
- `adel/detect/detect.ai.ts`: the detectors (`detect_run`), no model. Card (Luhn), IBAN (mod 97), email, phone (Moroccan and international), Moroccan CIN, and health and payment words in French, English and Arabic (with Darija). Word lists run on phrases of their own language. Each hit has the span_id, the detector id, offsets and a masked preview: the value never leaves the file.
- `adel/flag/flag.ai.ts`: from hits to flags. One draft per detector and phrase, with the pack's candidate clauses. The clause check drops a flag whose `clause_id` is not in the loaded pack version or not a candidate for the hit. The flag is always built by code: `certification: false`, fixed statement, the clause's severity, evidence limited to this meeting's phrases, and a note that never repeats the value. `adel_flag_by_rules` builds the same flag without the model, so Adel keeps flagging when Qwen3 is down.
- `constant/types.ts`: the pack, Explainer and flag schemas.
- Tests (`bun test agents/adel`): 20 labelled clear phrases (card, IBAN, ID: 100%), 20 context phrases (contact, health, payment words: 100%), 20 ordinary business phrases (no flag), the signature checks and the clause check.

Not done yet: the Explainer (prompt, agent, `policy_list_clauses` tool), the `adel_flag` table, the `mawiid.adel.v1` topic to host and moderators, the Adel loop in the agents service, `GET /adel/flag`, the pack selection per tenant, and the frontend panel. `adel/index.ts` is still Omar's placeholder.

## Missing

- Adel and Azimuth: prompt, tools and output schema in each placeholder.
- Calling `ai_watch_workflow` for each finished transcript span (from the transcript save or the room stream).

## How to test

- Router and agents, with no model needed: run `bun test agents`.
- Qwen3 answers: run `bun run llm:check` from `apps/backend`, with the `LOCAL_LLM_*` values filled in the root `.env`. Expected output: `[llm] model { text: "ok", ... }`.
- Full workflow with Qwen3 on a real room: `bun run llm:check <room_uid>`. Expected output: `[llm] completed { agent: "anis", reason: "name", text: <Anis's answer>, ... }`.
