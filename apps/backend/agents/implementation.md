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

Rules first, the model only after a hit (guideline §6.2): no hit, no model call. Adel flags; he never certifies.

- `adel/pack/pack.ai.ts`: the pack loader. One JSON file per pack (`<name>.json`) with its Ed25519 signature next to it (`<name>.json.sig`, base64, over the file's exact bytes). Folder: `ADEL_PACKS_DIR` (the read-only `/packs` volume in production), else `adel/packs/`. Public key: `ADEL_PACK_PUBLIC_KEY` (PEM or base64 DER). A signature that does not verify is a hard stop; without a key, packs load unsigned in dev only. `adel_pack_selection` loads the packs named in `ADEL_PACKS` (comma-separated, default `gdpr`) and the tenant overlay named in `ADEL_PACK_OVERLAY` (`custom.<tenant>.json`, signed like the rest). Clause ids must be unique across the loaded packs. `hipaa` and `hds` are hooks only and are refused. Agents only read packs (red line 9).
- `adel/packs/`: `gdpr.json`, `dora.json`, `nis2.json`, all **drafts** (`2026.12.0-draft`, real article numbers) until Sagin approves the clause content and signs them.
- `adel/detect/detect.ai.ts`: the detectors, no model. Card (Luhn), IBAN (mod 97), email, phone, Moroccan CIN, secrets (password said with its value, API keys, private keys), and health, payment, security-incident and ICT-disruption words in French, English and Arabic (with Darija). Words with a business meaning are left out or need their context ("hack", "compromised", "surgery", "diagnosed", "downtime", اختراق alone). French and English lists run on phrases of their own language; Arabic lists run on every phrase and French lists also on Arabic ones (mixed Darija and French). Every match is kept, so every one is masked before the model.
- `adel/flag/flag.ai.ts`: from hits to flags. **One flag per phrase, pack and clause**: each pack gets its own flag ("this pack flags this clause": GDPR does not hide NIS2's or DORA's duty), and detectors that point at the same clause in one phrase are merged (a card number said with the words "card number", "cancer" in the French and English lists), named after the most specific one. The clause check refuses a `clause_id` that is not in a loaded pack version or not a candidate for the hit. The flag is always built by code: `certification: false`, fixed statement, the clause's severity, evidence limited to this meeting's phrases. The model's note is replaced by the default note when it holds a value (digits, email, key), a verdict word (compliant, illegal, violation, conforme, مخالف…) or a participant's name; health flags always get the default note. `adel_flag_by_rules` builds the same flag without the model.
- `adel/explainer/`: the Explainer (profile `adel_explainer`, Qwen3, temperature 0, 200 tokens, 10 s). It reads the candidate clauses through the Tool Broker (`tools/adel_tool/policy.tool.ts`, `policy_list_clauses`, audited), gets the phrase **masked** (values and participants' names), and must answer in a schema built for each call: `clause_id` is an enum of that hit's candidates, so vLLM cannot write another one.
- `adel/adel.run.ai.ts`: one room's new phrases: detect, then the Explainer (or the rules if the model is off or fails), the clause check, then the `adel_flag` row, its audit row (ids only) and an `ai_usage` row for a model call. When the model fails, times out or its answer is rejected (audited as `adel.model.rejected`), the rules write the flag: a model mistake never hides a real hit. A phrase, detector and pack is flagged once (unique index).
- `adel/adel-loop.ai.ts`: consumer group `adel` on each room stream, in the agents service (`src/agents.ts`). Sends each flag on `mawiid.adel.v1` to the active host and moderators only. First time it sees a room: audit `adel.pack.loaded` (or `adel.pack.refused` with the reason, and no flags).
- `adel/index.ts`: exports the loop, and `agent_adel`, the entry `workflow/watch.ts` calls for one phrase (`meeting_id` = room uid, `span_id` = transcript_segment_id). Like `agent_anis`, it is the real agent: it runs the same `adel_room_run` as the loop (Explainer or rules, saved, audited, sent on `mawiid.adel.v1`), reads the phrase from the vault, and returns the model id or `rules`. A phrase the loop already flagged is not flagged twice. **Omar's placeholder was replaced**; `watch.ts` now passes `span_id` and the returned model.
- `GET /adel/flag?room_uid=` (`src/module/tenant/adel/`): the meeting's flags, host and active moderators only.
- Table `adel_flag` (tenant migration `20261210120000_add_adel_flag`). Contract: `room_topic.adel`, `type_room_event_adel_flag` in `packages/contracts/src/room.ts`.
- Tests (`bun test agents/adel`): labelled phrases (clear, context, security; 25 ordinary phrases with no flag), signatures, pack selection, clause check, and the full run against a fake Qwen3 server (masking, clause enum, rules fallback, one flag per pack, dedupe, loop, delivery, endpoint roles), plus the review's false positives (10 Dec) as no-flag phrases.

Not done: the frontend panel, the tenant-admin pack setting (env vars for now), Sagin's approved and signed packs.

### Testing Adel with Qwen3

From `apps/backend`, with `LOCAL_LLM_BASE_URL` (with `http://`), `LOCAL_LLM_MODEL` and `LOCAL_LLM_BASE_API_KEY` in the root `.env`, and `ENV=dev` (the draft packs are unsigned):

1. `bun run llm:check`: Qwen3 answers.
2. `ENV=dev ADEL_PACKS=gdpr,dora,nis2 bun run adel:check`: 14 sample phrases (fr, en, Darija, mixed Darija and French, one prompt injection, two with no hit) through the real pipeline on a throwaway local vault. Each flag shows its pack, clause, severity, `by model` or `by rules (model: <why>)`, and the note. Expected: one flag per pack that covers the hit, all `by model`, no value, name or verdict in any note, the last two phrases `no flag`. `bun run adel:check "<your phrase>"` tries one phrase; `--rules` runs without the model.
3. In a real meeting: start the agents service; speak a card number or "we had a ransomware attack"; the host gets `mawiid.adel.v1`, and `GET /adel/flag?room_uid=` lists the flag.

## Missing

- Azimuth: prompt, tools and output schema in its placeholder.
- Calling `ai_watch_workflow` for each finished transcript span (from the transcript save or the room stream). Until then the agents-service loop is how Adel runs; both paths give the same flags.

## How to test

- Router and agents, with no model needed: run `bun test agents`.
- Qwen3 answers: run `bun run llm:check` from `apps/backend`, with the `LOCAL_LLM_*` values filled in the root `.env`. Expected output: `[llm] model { text: "ok", ... }`.
- Full workflow with Qwen3 on a real room: `bun run llm:check <room_uid>`. Expected output: `[llm] completed { agent: "anis", reason: "name", text: <Anis's answer>, ... }`.
