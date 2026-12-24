# AI agents: workflow (Omar)

## Implemented

- `registery/index.ts`: Qwen3 on the DGX (vLLM, OpenAI-compatible), the only model provider. Reads `LOCAL_LLM_BASE_URL`, `LOCAL_LLM_MODEL` and `LOCAL_LLM_BASE_API_KEY`. `ai_model()` builds the provider on first use (and again if the address or key changes), so tests and the HTTP backend can load it without the model configured; `ai_model_id()` gives the model name for `ai_usage`.
- `workflow/router.ts`: picks the agent with no model call, in the book's order (§7.4):
  1. a name addressed (Anis, Adel or Azimuth) → that agent;
  2. a data question (how much, combien, montant, شحال, قداش, كم, a quarter or a year…) with a term of an approved catalog view → Azimuth;
  3. agenda, goals, briefing or "did we cover" (English, French, Arabic, Darija) → Anis;
  4. "are we allowed", "are we compliant" and the like (English, French, Arabic, Darija) → Adel;
  5. else Anis.
- `workflow/index.ts`: VoltAgent workflow `ai_workflow`, for questions: `route`, then `agent` (Anis, Adel or Azimuth). Input `{ tenant_id, meeting_id, user_id, text, addressed, request_uid }`: `addressed` skips the router (the Azimuth loop sends `azimuth`), `request_uid` is the question's uid; the `route` step refuses another tenant. It returns `{ agent, reason, text, model, latency_ms, azimuth }`, where `azimuth` is Azimuth's full answer (or `null`); `model` is `rules` for Adel's answer (no model call).
- `workflow/watch.ts`: VoltAgent workflow `ai_watch_workflow`, for Adel's watch. It takes one finished transcript span `{ tenant_id, meeting_id, span_id, text }`. Questions to Adel ("are we compliant?") go through `ai_workflow` instead (see Adel below).
- `adel/` and `azimuth/`: see their sections below.
- `constant/types.ts`: all constants, types and schemas, including Anis's output schemas (`schema_agent_anis_voice`, `schema_agent_anis_scribe`).

## Anis (Saad)

- `anis/index.ts`: `agent_anis`, the entry the workflow calls. `meeting_id` is the room uid. It refuses another tenant, answers from that room's vault only with Anis Voice and the Citation Check, and writes one `ai_usage` row and one audit row (ids and counts only). The workflow returns the answer as text; `POST /anis/ask` returns the full shape (covered and uncovered goals, span ids). It also exports the three loops the agents service (`src/agents.ts`) runs.
- `anis/clerk/`: rules, no model. Goal coverage (open, touched, covered) and the host's alerts (`goal_open`, one card per goal still open 7 minutes before the end). Works when the model is down.
- `anis/voice/`: live questions. Prompt, agent (the `meeting_*` tools through the Tool Broker, schema-forced answer), the run (8 s from the question, then Citation Check, vault, `ai_usage`, audit) and the loop that answers questions saved by `POST /anis/ask`.
- `anis/scribe/`: the recap draft after the room ends, within 40 s, confirmed by the host.
- `anis/anis-meetings.test.ts`: French and Darija meetings end to end, with the red lines.
- `tools/anis_tool/`: the six `meeting_*` tools (agenda, goals, briefing, transcript search, roster, clock) and their inputs. The room always comes from the call context, never from the model.
- `tools/index.ts`: every model-facing tool by name (the Tool Broker's allowlist reads it). `tools/utils.ts`: the check every tool starts with (profile allowed, audited).

Shared by all three agents, in `src/ai/`: profiles (`profile.ai.ts`), Tool Broker, Citation Check, audit chain, model slots, room stream, log and metrics. The HTTP API is `src/module/tenant/anis/` (its readme has the details).

## Adel (Abdellah)

Rules first, the model only after a hit (guideline §6.2): no hit, no model call. Adel flags; he never certifies. **The MAWIID-AI-BOOK (§7.2, §12) is the spec**: one meeting, one pack, and on the pilot the pack's own words are the detectors.

- `adel/pack/pack.ai.ts`: the pack loader. One JSON file per pack (`<name>.json`) with its Ed25519 signature next to it (`<name>.json.sig`, over the file's exact bytes: the 64 raw bytes `openssl pkeyutl -sign -rawin` writes, or the same in base64). Omar signs on the release machine: `openssl pkeyutl -sign -inkey pack-signing-private.pem -rawin -in gdpr.json -out gdpr.json.sig`; the private key never comes to the repo or the container (`*.pem` is git-ignored). Folder: `ADEL_PACKS_DIR` (the read-only `/packs` volume in production), else `adel/packs/`. Public key: `ADEL_PACK_PUBLIC_KEY` (PEM or base64 DER). A file that does not verify is never loaded; without a key, packs load unsigned in dev only. **The previous good pack** (book §7.2): each verified pack is copied with its signature to `ADEL_PACK_GOOD_DIR` (`/data/adel-packs` in compose); when a new file is rejected (bad signature, missing, invalid), that copy is verified again and loaded, marked `kept`. With no good copy (or no `ADEL_PACK_GOOD_DIR`), the pack is not loaded. `adel_pack_selection` loads **one** pack, named in `ADEL_PACKS` (default `gdpr`; a list is refused with `adel-pack-one-only`), plus the tenant overlay named in `ADEL_PACK_OVERLAY` (`custom.<tenant>.json`, signed like the rest). A swap to DORA or NIS2 is an env change and a restart, not a rebuild. `hipaa` and `hds` are hooks only and are refused. Agents only read packs (red line 9).
- `adel/packs/`: `gdpr.json`, `dora.json`, `nis2.json`, **1.0.0-pilot**, copied from book §12: `gdpr.identifier.1`, `gdpr.secret.1`, `dora.ict.1`, `nis2.incident.1`. A clause has its `terms` (the lexicon), its `severity`, its `host_line` and `participant_visible: false` (true is refused: nothing shows a flag to participants yet). A clause may also name built-in `detectors` for a later pack; the pilot packs name none.
- `adel/detect/detect.ai.ts`: `adel_terms_run` finds a pack's own words (case, accents, ’, spacing and a plural s ignored; whole words only) and names the hit `term.<clause_id>`; what follows the words up to the end of the sentence is masked with them, so "the password is hunter" reaches the model as "password is […]". The built-in detectors (card (Luhn), IBAN (mod 97), email, phone, Moroccan CIN, secrets, and health, payment, security-incident and ICT-disruption words in French, English and Arabic with Darija) still run on every phrase, but with the pilot packs only to mask values before the model: a hit no loaded clause points at gives no flag.
- `adel/flag/flag.ai.ts`: from hits to flags. **One flag per clause and phrase** (book §4: same clause and same evidence, one flag): hits that point at the same clause in one phrase are merged ("mot de passe" twice; a secret value said with "password is"), named after the most specific one; two clauses in one phrase are two flags. The clause check refuses a `clause_id` that is not in the loaded pack version or not a candidate for the hit. The flag is always built by code: `certification: false`, fixed statement, the clause's severity, evidence limited to this meeting's phrases. The model's line is replaced by the clause's `host_line` when it holds a value (digits, email, key), a verdict word (compliant, illegal, violation, conforme, مخالف…) or a participant's name; health flags always get the `host_line`. `adel_flag_by_rules` builds the same flag, with the `host_line`, without the model.
- `adel/explainer/`: the Explainer (profile `adel_explainer`, Qwen3, temperature 0, 200 tokens, 10 s). It reads the candidate clauses (`clause_id`, `host_line`, `severity`) through the Tool Broker (`tools/adel_tool/policy.tool.ts`, `policy_list_clauses`, audited), gets the phrase **masked** (values, pack words and what follows them, participants' names), and must answer in a schema built for each call: `clause_id` is an enum of that hit's candidates, so vLLM cannot write another one.
- `adel/adel.run.ai.ts`: one room's new phrases: detect, then the Explainer (or the rules if the model is off or fails), the clause check, then the `adel_flag` row, its audit row (ids only) and an `ai_usage` row for a model call. When the model fails, times out or its answer is rejected (audited as `adel.model.rejected`), the rules write the flag: a model mistake never hides a real hit. A phrase, detector and pack is flagged once (unique index): Friday check 4 is a test ("mot de passe" gives one `gdpr.secret.1`, a repeat adds none).
- `adel/adel-loop.ai.ts`: consumer group `adel` on each room stream, in the agents service (`src/agents.ts`). Sends each flag on `mawiid.adel.v1` to the active host and moderators only. First time it sees a room: audit `adel.pack.loaded`, preceded by `adel.pack.rejected` (the code and the kept version) when a rejected file fell back to the previous good pack. With no pack at all: `adel.pack.rejected` with `kept: null`, no flags, and the host and moderators get `{ type: 'adel.pack', state: 'not_loaded', text: 'pack not loaded' }` on `mawiid.adel.v1`.
- `adel/index.ts`: exports the loop, and `agent_adel`, the entry `workflow/watch.ts` calls for one phrase (`meeting_id` = room uid, `span_id` = transcript_segment_id). Like `agent_anis`, it is the real agent: it runs the same `adel_room_run` as the loop (Explainer or rules, saved, audited, sent on `mawiid.adel.v1`), reads the phrase from the vault, and returns the model id or `rules`. A phrase the loop already flagged is not flagged twice. **Omar's placeholder was replaced**; `watch.ts` now passes `span_id` and the returned model.
- `adel/adel.answer.ai.ts`: the answer to "are we compliant?" (book §7.2), `agent_adel_answer`, which `ai_workflow` (`workflow/index.ts`) calls when the router picks Adel. No model: the pack and version (and whether it is a kept previous version), the meeting's open flags grouped by clause, most serious first, with their saved notes, then the fixed line "This pack flags clauses; it does not certify. Certification stays with the customer's legal owner." With no pack: "Pack not loaded: Adel writes no flags." One `adel.answer` audit row (counts and pack ids only).
- Router (`workflow/router.ts`, Omar's; patterns in `constant/types.ts`), book §7.4: the name Adel / عادل routes to Adel; "are we allowed", "are we compliant", "is this allowed", "can we share this", "sommes-nous conformes", "a-t-on le droit", "conformité", "واش مسموح", "هل يحق لنا"… route to Adel (reason `compliance`) after the agenda and catalog rules, before the default.
- `GET /adel/flag?room_uid=` (`src/module/tenant/adel/`): the meeting's flags, host and active moderators only.
- Table `adel_flag` (tenant migration `20261210120000_add_adel_flag`). Contract: `room_topic.adel`, `type_room_event_adel_flag` and `type_room_event_adel_pack` in `packages/contracts/src/room.ts`.
- Tests (`bun test agents/adel`): the pilot packs (check 4, masking, DORA and NIS2, what the pilot does not name), pack words, signatures (raw openssl and base64, one flipped byte: check 5), one pack only, the previous good pack (copy, fallback, a changed copy refused), clause check, and the full run against a fake Qwen3 server on a test pack of built-in detectors (masking, clause enum, rules fallback, dedupe, loop, delivery, `adel.pack.rejected` and "pack not loaded", endpoint roles), the "are we compliant?" answer, and the router (`bun test agents/workflow`), plus labelled phrases and the review's false positives (10 Dec) for the built-in detectors.

Not done: the frontend panel (flags, the "pack not loaded" notice); the admin pack selection with a `pack_loaded` record and a live meeting keeping its version (book §4, §12; `ADEL_PACKS` for now); Omar's public key and `.sig` files.

### Testing Adel with Qwen3

From `apps/backend`, with `LOCAL_LLM_BASE_URL` (with `http://`), `LOCAL_LLM_MODEL` and `LOCAL_LLM_BASE_API_KEY` in the root `.env`, and `ENV=dev` (until Omar's `.sig` files and key arrive, the packs load unsigned):

1. `bun run llm:check`: Qwen3 answers.
2. `ENV=dev bun run adel:check`: 15 sample phrases (fr, en, one prompt injection) through the real pipeline with `pack.gdpr` on a throwaway local vault. Each flag shows its pack, clause, severity, `by model` or `by rules (model: <why>)`, and the note. Expected with gdpr: the first eight phrases flagged (`gdpr.secret.1` or `gdpr.identifier.1`, two flags for the seventh), all `by model`, no value, name or verdict in any note; the DORA, NIS2 and last three phrases `no flag`. `ADEL_PACKS=dora` or `nis2` flags their phrases instead. `bun run adel:check "<your phrase>"` tries one phrase; `--rules` runs without the model.
3. In a real meeting: start the agents service; say "le mot de passe du wifi"; the host gets `mawiid.adel.v1`, and `GET /adel/flag?room_uid=` lists the flag.
4. "Are we compliant?" through the workflow (`bun run llm:check` style, `ai_workflow.run`) answers with the pack version, that flag and the fixed line; `agent: adel`, `reason: compliance`, `model: rules`.

## Azimuth (Omar, Salim)

Questions on company figures, answered only from approved views, through the Purpose Gate, with the asker's own grants. The model never writes SQL and never writes a figure: code fills every number from the gate's rows. An answer always names its source, and a refusal is said plainly (`gate_unconfigured`, `no_view`, `no_grant`, `cap`, `not_sure`).

- `azimuth/index.ts`: `agent_azimuth`, the entry the workflow calls. It needs the runtime the loop puts in the workflow context (vault, room, saved question, gate client); without it, or for another question, it answers `not_sure` with no model call.
- `azimuth/azimuth.run.ai.ts`: one question, one deadline (10 s from the question, `AI_AZIMUTH_TIMEOUT_MS`):
  0. the gate's status (`GET /gate/status`): with no warehouse configured, the answer is `gate_unconfigured` (status `answered`, no number, no model call). This is the pilot setting (book §7.3);
  1. the asker's catalog through the Tool Broker (`catalog_list_views`, then `catalog_describe_view` for up to 12 views, audited);
  2. term match on all approved views: if the question only matches views the asker cannot read, `no_grant`; no granted view at all, `no_view`. No model call for either;
  3. the Planner (profile `azimuth_planner`, Qwen3, temperature 0) writes one plan in a schema built for each call: `view_id`, columns, filter columns and text values are enums of the asker's views, so vLLM cannot name anything else. It can refuse (`no_view`, `not_sure` with what is missing);
  4. the gate checks the plan (`/gate/propose`) and runs it (`/gate/execute`), with filters `eq`, `in`, `gte`, `lte` only, at most 50 rows and 3 s; its refusals become the answer (a gate timeout is `cap`, outcome `cap_timeout`);
  5. no rows: a fixed sentence with the conditions, never "zero sales";
  6. the Speaker (profile `azimuth_speaker`, temperature 0.2) writes one sentence with placeholders such as `{r0.total_sales_mad}`. The figure check refuses any number that is not a placeholder (numbers from the question are allowed), then code fills the placeholders in the asker's format (`4 812 300 MAD`, `4,812,300 MAD`). If the Speaker fails or is refused, a plain template gives the same figures;
  7. the source line (`Source : Ventes par ville et trimestre · 1 ligne.`), then the answer is saved once with its `ai_usage` rows and the audit row (ids only).
  For an Arabic question spoken in the meeting, the phrase's saved French (or English) translation is added for the term match and the Planner.
- `azimuth/planner/`, `azimuth/speaker/`: prompts (drafts: planner `draft-2026-12-18`, speaker `draft-2026-12-11`, for Sagin to approve) and agents. `azimuth/answer/`: language, the fixed sentences in en, fr and ar, number formats, the figure check and the template. `azimuth/catalog/`: catalog read and the router's terms (cached 60 s). `azimuth/gate/`: the gate client.
- `azimuth/azimuth-loop.ai.ts`: consumer group `azimuth` on each room stream, in the agents service (`src/agents.ts`), 3 questions at a time. Each answer goes on `mawiid.azimuth.v1` to the asker only. The loop starts only with `LOCAL_LLM_*`, `MAWIID_GATE_URL` and `GATE_SERVICE_TOKEN` set (log `azimuth on: gate <url>`), and keeps `agents:azimuth:alive` fresh so `POST /azimuth/ask` answers 503 when it is off. The agents service refuses to start if it sees `AZIMUTH_WAREHOUSE_URL`.
- `tools/azimuth_tool/`: `catalog_list_views` and `catalog_describe_view` (columns without their warehouse `source`). The user always comes from the call context, never from the model.
- `anis/clerk/clerk.ai.ts`: a question to Azimuth is not meeting content for Anis's goal coverage (`clerk_agent_question`).
- HTTP and data: `POST /azimuth/ask` and `GET /azimuth/ask` (`src/module/tenant/azimuth/`), the gate (`src/module/main/gate/`, its own process `src/gate.ts`), the catalog (`src/module/main/azimuth/`). Each has its `implementation.md`. Tables `azimuth_view`, `azimuth_grant` (main) and `azimuth_query` (vault). Contract: `room_topic.azimuth`, `type_azimuth_answer`, `type_room_event_azimuth_answer` in `packages/contracts/src/room.ts`. Metrics: `mawiid_agents_azimuth_answers_total{outcome}`, `mawiid_agents_azimuth_seconds`.
- Tests (`bun test agents/azimuth agents/tools/azimuth_tool src/module/main/gate src/module/tenant/azimuth`): the run through `ai_workflow` against a fake Qwen3 server (answer shape, enums, the figure check, masked values nowhere, zero rows, refusals, `gate_unconfigured`, a gate timeout as `cap`, model or gate down, the deadline, Darija with its translation, delivery to the asker only, no double answer), the gate, the tools and the endpoint.

Not done: the frontend (the "Azimuth, …" wake words, the answer card, the listener), `pack_block` and Adel on Azimuth answers (later), Sagin's approval of the prompts and of the demo view.

### Testing Azimuth with Qwen3

From `apps/backend`, with `LOCAL_LLM_BASE_URL`, `LOCAL_LLM_MODEL` and `LOCAL_LLM_BASE_API_KEY` in the root `.env`:

1. `bun run llm:check`: Qwen3 answers.
2. `bun run azimuth:check`: 11 questions (French, English, Arabic, Darija, a ranking, a comparison, a masked client, payroll without a grant, a city that is not in the data, a prompt injection) through the real pipeline, with an in-process gate and a throwaway SQLite warehouse. Each shows the status, outcome, plan and answer, then `as expected` or not. Expected: the right figures, `no_grant` for payroll, no figure for Agadir, and never the masked client name (the script exits with an error if it leaks). `bun run azimuth:check "<your question>"` tries one question.
3. In a real meeting: see `src/module/tenant/azimuth/implementation.md`.

## Missing

- Azimuth: prompt, tools and output schema in its placeholder.
- Calling `ai_watch_workflow` for each finished transcript span (from the transcript save or the room stream). Until then the agents-service loop is how Adel runs; both paths give the same flags.

## How to test

- Router and agents, with no model needed: run `bun test agents`.
- Azimuth with Qwen3: `bun run azimuth:check` (above).
- Qwen3 answers: run `bun run llm:check` from `apps/backend`, with the `LOCAL_LLM_*` values filled in the root `.env`. Expected output: `[llm] model { text: "ok", ... }`.
- Full workflow with Qwen3 on a real room: `bun run llm:check <room_uid>`. Expected output: `[llm] completed { agent: "anis", reason: "name", text: <Anis's answer>, ... }`.
