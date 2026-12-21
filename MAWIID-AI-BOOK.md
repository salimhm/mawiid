# Mawiid AI layer — book of truth

**Status:** blueprint. Designed, not built, not deployed.  
**Product:** Mawiid. This plane is not ZTroop and does not use Store A, Store B, or Store C.  
**This file is the only specification.** Older notes in this folder point here. If another page disagrees with this book, this book wins until this book is edited.  
**Date:** 27 Nov 2026.  
**Pilot:** one company box, one tenant `lds-pilot-1`, one week from Monday.  
**Names:** Anis, Adel, Azimuth.

The team executes from this file. Nothing in it is a claim that a server is already running.

---

## 1. The team

These five people do the pilot. Seats match the roles they already hold.

| | Name | Project role | Owns in this book |
|--|------|----------------|-------------------|
| 01 | **Omar Ghazi** | Backend and AI infrastructure | Postgres, schema and roles, model files on disk, scalability of the one box, the technical half of an overlay |
| 02 | **Ayoub Rahmoun** | Frontend and environment | The host, the container environment, the meeting panel in the browser, server stability |
| 03 | **Saad Kamroun** | Real-time AI and quality assurance | Captions, translation, the copilot trigger, auth and rooms he already built, automated tests |
| 04 | **Abdellah Marof** | QA and security testing | Manual tests, security tests that are not Grafana, the issue log, the security half of an overlay |
| 05 | **Salim Hmimi** | Backend performance and observability | Caption latency, missed captions, load, Grafana, the Voxtral Arabic evaluation |

**Overlay, pilot 1.** A custom clause list becomes active only when both lines exist: Abdellah Marof has recorded a security pass, and Omar Ghazi has set it to approved. Neither Anis, Adel, nor Azimuth can do that. The three template packs in section 12 do not wait for this pair. They are part of the release.

**Arabic speech.** Saad already shipped live translation for French, English, Arabic, and Darija, plus captions, RTL, auth, rooms, moderation, and chat. Salim is evaluating Voxtral for Arabic transcription. Pilot 1 still starts on the Whisper model in section 8 so Monday has a file on disk. Voxtral replaces it only after Salim writes the result into section 8 and Omar swaps the weight file. Until that line exists, Whisper stays.

---

## 2. What this layer is

Mawiid already carries the call: video, speech-to-text, translation, roster, rooms, chat. This layer adds three named workers inside the customer’s data boundary.

| Name | Say it | Role (EN) | Role (FR) | Mark | Does | Does not |
|------|--------|-----------|-----------|------|------|----------|
| **Anis** | AH-niss | Executive companion | Compagnon de séance | Bookmark with a live dot | Agenda coverage, the 7-minute card, answers about this meeting, the recap draft | Legal judgment, warehouse queries, publishing the recap |
| **Adel** | AH-del | Compliance watch | Veille conformité | Plain shield, empty | Flags a span or an answer against a pack clause | Certify, write a pack, run a second query |
| **Azimuth** | AZ-ih-muth | Data guide | Guide des données | Circle and one needle | One approved view, then a gated read | Free SQL, hold the warehouse password, invent a figure from the transcript |

Arabic, for the team only. It does not go on the client screen.

- Anis is أنيس, the companion in the room. It sounds like the herb anise. The herb is a different word. Do not say Anis means anise.
- Adel is عادل, the just one. It sounds like the European name Adel. That name means nobility in German. Do not say Adel means nobility.
- Azimuth is the English word from Arabic السموت (*as-sumūt*), the directions.

Atlas, Sentinel, and Nexus were the 16 Nov 2026 working titles. The screen says Anis, Adel, and Azimuth. One public name each. Colors on the dark meeting UI: Anis on the violet panel, Adel in amber when a flag is up, Azimuth in teal when a figure comes back.

A **router** is a function in front of them. It is not a fourth name.

Six **pipes** run on every turn: Tenant Lock, Egress Gate, Tool Broker, Citation Check, Purpose Gate, Audit Chain. A prompt may coach the model. The pipes still run when the prompt is ignored.

Three places run the same workers:

1. **Sovereign box.** One customer, their machine, no content leaving. This is the pilot.
2. **Regional.** Mawiid runs a region later. Many companies. One database per company. Audio stays in `home_region`. Not this week.
3. **Hybrid.** Their box keeps the meetings. Mawiid later ships signed updates and receives version and up/down only. Not this week.

Memory is retrieval over the meeting, the pack, and the approved views. This layer does not train weights on meetings.

---

## 3. Red lines

A break is a defect.

1. Company A never reads Company B’s audio, transcript, vectors, prompts, warehouse rows, or audit.
2. On the Sovereign pilot, audio, transcript, prompts, completions, and embeddings stay on the box. Health in Grafana carries counts, latency, and version.
3. Air gap means the host has no default route and updates arrive on media. The pilot starts as Sovereign (containers cannot reach the internet). Call it air-gapped only after Abdellah records that the host route table has no default route. This book does not certify an air gap.
4. Adel’s sentence is “this pack flags this clause.” Certification stays with the customer’s legal owner. The stored field `certification` is false.
5. Azimuth proposes a plan. The Purpose Gate is a separate process and the only holder of the warehouse password. The pilot leaves that password empty, so the gate answers `gate_unconfigured`.
6. Anis proposes owners and decisions. A person confirms before export.
7. A claim cites a transcript span, a pack clause id, or a view result. Otherwise the answer is `not_sure` and names the gap.
8. No weight training on meetings.
9. An agent cannot swap the active pack or widen a grant.
10. Sentiment is off. `pack.gdpr` sets `forbids_sentiment`. A toggle does not bring it back.
11. The model process does not log prompt or completion bodies. Logs may carry tenant id, token counts, latency, and model version.
12. The product is a blueprint until the Friday evidence in section 16 is actually pass.

Inherited engineering rules, not the ZTroop armies: a named part may be a model, a rule, or a plain function. Least privilege. Append-only audit. Human approval before a custom overlay is active. Loud uncertainty.

---

## 4. Records

One Postgres 16 database named `mawiid` for the one tenant. A meeting is rows plus a vector namespace, not a second database server.

Every AI row carries `tenant_id`, `meeting_id` when it belongs to a meeting, `user_id` when a person asked, and `agent` (`router`, `anis`, `adel`, `azimuth`, `gate`, `ingest`).

| Table | Holds |
|-------|--------|
| `meeting` | Title, start, end, `warn_before_seconds`, state `scheduled` / `live` / `sealed` / `exported`, working language, pack id and version |
| `roster` | `user_id`, display name, role `host` or `participant` |
| `agenda_item` | Position, title, planned seconds |
| `goal` and `briefing_point` | Title, cues the host typed, state `open` / `touched` / `covered`. A briefing point may be marked `must_cover` |
| `span` | Seq, speaker label, roster id if known, `t0`, `t1`, language, `text`, `text_working`, `asr_confidence` |
| `coverage` | Goal id, state, span ids |
| `alert` | One `goal_open` card per goal per meeting |
| `question` / `answer` | The ask and the checked JSON |
| `recap_draft` | Version, body, status `proposed` / `confirmed` / `discarded` |
| `flag` | Adel’s shape. `certification` false |
| `pack_loaded` | Pack id, version, signature ok, who selected it |
| `overlay` | Version, status `submitted` / `approved` / `active` |
| `view_def` / `grant` | Azimuth’s catalog. Admin writes. Agents do not |
| `query_log` | Query id, view, grant, row count, refusal. The statement is kept for audit and is off the meeting panel |
| `audit_event` | Hash chain. Insert only |
| `export` | Confirmed draft version, who exported, destination `internal_kb` |
| `install` | Image version, egress mode, license window |

Hash chain, each insert: previous hash for this tenant, or the genesis hash created at install; hash of the payload; new hash over previous + payload + event id + time. No update and no delete. Clock is the host clock, recorded as `clock_source: host`.

Database roles Omar creates:

| Role | May | May not |
|------|-----|---------|
| `gateway_role` | Insert meetings, spans, audit | Update or delete `audit_event` |
| `anis_role` | Read the meeting, insert drafts and action proposals | Touch `view_def` or `pack_loaded` |
| `adel_role` | Read spans and clauses, insert `flag` | Update `pack_loaded` |
| `gate_role` | Read views and grants, insert `query_log` | Run inside the agent process |
| Admin route on the gateway | Select a template pack | Be exposed as an agent tool |

Vector rows are filtered by `meeting_id`. A search without that filter is a defect.

Idempotency: a span id is stored once. One goal-open alert per goal. One flag per clause plus evidence. One answer per question id. A new recap version only after a new seal or an admin rebuild.

---

## 5. The turn, every time

1. **Tenant Lock.** Session tenant equals the meeting tenant. A miss stops the turn. The error text has no span and no row.
2. **Role.** Host, participant, or tenant admin, from the roster or the admin list.
3. **Egress.** This turn opens no socket off the box. The model call stays on the local model port.
4. **Router,** when a person is talking to the copilot. A caption span skips the router and goes to the Clerk and Adel.
5. **Tool broker.** The tool name is on that agent’s list, or the call is denied and audited.
6. **Model,** only for Voice, Scribe, Anis’s cue suggestions (section 7.1), Adel’s optional sentence, and Azimuth’s planner and speaker. The Clerk, the detectors, and the Purpose Gate do not call it.
7. **Citation check.** Ids in the saved body must have come back from a tool on this turn. Failures move to `not_sure`.
8. **Adel on the way out** for any host-visible answer or draft.
9. **Audit append.**
10. **Push** to the panel.

The model’s text is untrusted input to steps 7 and 8.

---

## 6. One meeting, start to finish

**Schedule.** The host saves agenda, goals, cues, and briefing points. The gateway copies the current pack version onto the meeting. A pack change after the start applies to the next meeting.

**Join.** TLS to the gateway only. Saad’s existing auth resolves the person. Someone off the roster and not an admin gets no captions and no copilot.

**Captions.** Speech returns a final utterance. Ingest writes it while the meeting is `live`. `text` is the original. `text_working` is the FR/EN/AR line the translator already produced, when it exists. Clerk and Adel read `text_working` when it is there, else `text`. Confidence below **0.45** is stored and is not coverage.

**Live.** Clerk updates coverage under a lock. Adel runs detectors. The host sees both cards. Participants see Anis’s goal card. They see an Adel flag only when that clause says `participant_visible`. The pilot clauses do not.

**Ask.** Text box or push-to-talk enters the router. The asker sees the answer. Others do not see Azimuth’s rows.

**Seal.** The host ends the call, or the gateway seals at the scheduled end plus **60 seconds**. Late spans are dropped and audited as `span_rejected_sealed`.

**Recap.** Scribe writes `proposed`. A person edits, confirms, or discards. Export copies a `confirmed` version into the tenant knowledge base and writes `export`. A proposed draft cannot export.

**After.** The meeting’s vectors stay, still filtered by meeting and tenant.

Locks: Redis key on coverage and on seal. If Redis is down, Omar’s code takes a Postgres row lock and the meeting continues.

---

## 7. How each agent executes

### 7.1 Anis

Allowlist: `meeting.get_agenda`, `meeting.get_goals`, `meeting.get_briefing`, `meeting.search_transcript`, `meeting.get_roster`, `meeting.get_clock`, `meeting.write_recap_draft`, `meeting.write_action_proposal`.

Denied: catalog, warehouse, packs, publish, grant, export.

**Clerk.** On every stored span, and every **15 seconds**. For each goal and briefing point:

1. A span at or above the confidence floor that contains a cue as a whole word sets `covered` and keeps that span id.
2. Else a span that shares three or more content words with the title sets `touched`.
3. Else the state stays `open`.

An embedding may help search. An embedding alone does not mark a goal covered. The host can see the cue and the span.

**Cue suggestions.** *Proposed 21 Dec 2026, waiting for the team’s approval.* While someone writes a goal, Anis may propose cues for it, with the model. Only cues the person keeps are saved and used. The Clerk still marks a goal covered by cues alone and never calls the model, and an agenda can be written with the model stopped.

Alert when the goal is `must_cover` or is a normal goal, the state is `open`, now is at or after `ends_at - 420 seconds`, and no `goal_open` alert exists yet. The card is goal id, title, and minutes left. The model can be stopped and this card still fires.

**Voice.** Load clock, agenda, goals, briefing, roster, and up to **12** spans from this meeting only. The model returns JSON:

```yaml
question_id: string
uncovered: [{ goal_id, title, evidence }]
covered: [{ goal_id, span_ids }]
answer: string
not_sure: [{ point, reason }]
```

Every span id and goal id must exist on this meeting. Failures move to `not_sure` with reason `citation`. If the model process is down, or the deadline trips (**8 seconds** on the GPU profile, **20 seconds** on the CPU profile), Voice returns the Clerk’s lists, an empty `answer`, and reason `model_unavailable`. Voice does not call Azimuth. A question that needs a company view returns reason `needs_azimuth`.

Sampling: temperature **0.1**, max tokens **800**.

**Scribe.** After seal. Temperature 0.1, max tokens **2000**. Drop any summary line, decision, or action whose span ids are missing or unknown. `proposed_owner` is a roster user id or null. Contributors are roster users who have a span. A speaker label with no roster join stays a label. Strip `sentiment` always while `pack.gdpr` is loaded. Status stays `proposed`. The host sees a count of dropped unquoted lines.

Action items stay proposed until a person accepts the owner.

### 7.2 Adel

Allowlist: `meeting.read_spans`, `policy.get_loaded_pack`, `policy.list_clauses`, `detect.run`, `meeting.write_flag`.

He loads the meeting’s pack version plus an active overlay. Detectors on the pilot are the lexicons in section 12. A hit whose clause id is not in the loaded set is dropped and audited. The same clause and the same evidence are one flag. The host line is the clause’s `host_line`. A model sentence is kept only when it contains that same clause id. Otherwise the stored line is `host_line`. The writer sets `certification` false.

Asked “are we compliant?”, Adel lists the open flags and the pack version, and the fixed line that certification stays with the customer’s legal owner.

A bad pack signature writes `pack_rejected` and keeps the previous good pack. If none exists, the host sees “pack not loaded” and Adel writes no flags.

### 7.3 Azimuth

Allowlist: `catalog.list_views`, `catalog.describe_view`, `query.propose`, `query.execute_gated`.

`list_views` is already limited to the caller’s grants. Being in the meeting is not a grant.

The planner returns one `view_id`, a purpose string, and filters. Ops allowed: `eq`, `in`, `gte`, `lte`, and only on columns the view declares as filterable. The gate binds them as parameters. It does not concatenate the planner’s text into SQL. Joins, if any, are already inside the admin’s saved statement. The gate rejects a statement that is not a single read.

Cap **50** rows. Timeout **3 seconds**. Timeout or cap refusal is `cap`. No view is `no_view`. No grant is `no_grant`. Empty warehouse configuration is `gate_unconfigured`.

The speaker may say a number only when that number is in the grid. Otherwise the panel shows the view title, the row count, and the masked grid. Azimuth does not fill a gap from the transcript. A spoken “75” is Anis’s evidence. It is Azimuth’s evidence only when the grid contains it.

The pilot has no warehouse password. Every Azimuth question this week ends in `gate_unconfigured` until Omar and the customer add a view later. That refusal is a pass, not a broken agent.

### 7.4 Router

First match, no model:

1. The text names Anis, Adel, or Azimuth, in either language.
2. The text contains a term on a view this caller can use. This week that list is empty, so this step does not fire.
3. Agenda, goals, briefing, “did I forget”, “did we cover”, “what’s left” go to Anis.
4. “Are we allowed”, “what did Adel flag” go to Adel.
5. Anything else goes to Anis.

Push-to-talk sets `mode: copilot` and always routes, even without a name.

---

## 8. Locked technical choices

| Choice | Value |
|--------|--------|
| GPU chat | `Qwen/Qwen2.5-7B-Instruct-AWQ` on vLLM. Apache-2.0. Context **8192**. GPU memory fraction **0.70**. Request logs off |
| CPU chat, fallback box | `Qwen2.5-7B-Instruct-Q5_K_M.gguf` from `bartowski/Qwen2.5-7B-Instruct-GGUF`, about 5.44 GB, on llama.cpp. Same family |
| Speech, pilot | `Systran/faster-whisper-large-v3`, int8, on CPU. Upstream Whisper is MIT |
| Arabic ASR candidate | Voxtral, under evaluation by Salim. Not loaded for the Monday start |
| Database | Postgres 16, database `mawiid` |
| Cache and locks | Redis 7 |
| Auth | Local accounts, the auth Saad already built. OIDC fields stay empty this week |
| Tenant | One. `lds-pilot-1` |

Speech stays on CPU so the GPU belongs to vLLM. A 16 GB card shared with Whisper is an out-of-memory risk in week 1.

### Hardware Ayoub books

| | GPU box, book this | CPU fallback |
|--|--------------------|--------------|
| vCPU | 8 | 16 |
| RAM | 32 GB | 32 GB |
| GPU | 1× NVIDIA, 16 GB VRAM minimum, 24 GB comfortable | none |
| Disk free | 200 GB SSD | 200 GB SSD |
| Also | Driver that matches the vLLM image, NVIDIA container toolkit | none |

### Numbers

| Key | Value |
|-----|--------|
| Clerk warn lead | 420 seconds |
| Clerk clock tick | 15 seconds |
| ASR confidence floor | 0.45 |
| Silence that ends a voice turn | 700 ms |
| Azimuth row cap | 50 |
| Azimuth timeout | 3000 ms |
| Seal grace | 60 seconds |
| Meeting retention | 90 days |
| Audit retention | 365 days |
| Voice deadline, GPU chat | 8 seconds, then the coverage table |
| Voice deadline, CPU chat | 20 seconds, then the coverage table |
| Caption target, CPU speech | 4 seconds from end of utterance to stored span |
| Clerk card after the span, when the 7-minute rule is already true | 500 ms, model stopped |

Omar confirms the weight files match these names before Ayoub starts the model process. A different file is a book edit, not a silent swap.

---

## 9. The box

Ayoub builds the environment from this section. One published port. Everything else has no route off the host.

| Process | Listens | Published on the host | Holds |
|---------|---------|----------------------|--------|
| Gateway | 8443 | yes, TLS | Sessions, router entry, tenant key, pack public key |
| Agents (Anis, Adel, Azimuth, router) | 8081 | no | No warehouse password, no tenant key, no pack private key |
| Purpose Gate | 8082 | no | Warehouse password, empty this week |
| Speech | 8083 | no | Whisper weights, read only |
| Model gateway | 8080 | no | Forwards to the runtime, logs bodies off |
| Model runtime, GPU | 8000 | no | AWQ weights, read only |
| Model runtime, CPU fallback | 8000 | no | GGUF file, read only. Not started on the GPU box |
| Postgres | 5432 | no | `pgdata` |
| Redis | 6379 | no | Locks only, no snapshots required |

The agent process, the gate, and Postgres run as three different OS users.

### Environment the processes read

| Name | Value on the pilot |
|------|--------------------|
| `INSTALL_TENANT_ID` | `lds-pilot-1` |
| `EGRESS_MODE` | `sovereign` |
| `AUTH_MODE` | `local` |
| `SERVED_MODEL_NAME` | `qwen2.5-7b-instruct` |
| `SPEECH_DEVICE` | `cpu` |
| `DATABASE_URL` | Postgres on the internal network, database `mawiid` |
| `REDIS_URL` | Redis on the internal network |
| `MODEL_GATEWAY_URL` | the model gateway, agents only |
| `PURPOSE_GATE_URL` | the gate, agents only |
| `SPEECH_URL` | speech, gateway only |
| Clerk, ASR, Azimuth, retention keys | the table in section 8 |
| `WAREHOUSE_URL`, `WAREHOUSE_USER`, `WAREHOUSE_PASSWORD` | empty, gate process only |
| `OIDC_ISSUER` | empty |

Bootstrap admin password is set for the first boot and then removed from the environment. Saad’s user table holds the real accounts after that.

### Secrets

| Secret | Created by | Lives |
|--------|------------|--------|
| Tenant key, 32 random bytes | Omar, on the host | Gateway only, mode 0400 |
| Pack signing private key, Ed25519, OpenSSL 3 | Omar, on a release machine that is not the pilot | That machine only. No container |
| Pack signing public key | derived from the private key | Gateway and agents, read only |
| Warehouse password | absent this week | Gate environment only, when it exists later |

Abdellah’s check: the agent process environment contains none of the warehouse password, the tenant key, or the pack private key.

### Weights

Download on a machine that is allowed online. Carry the files to the pilot. The pilot does not fetch them at start.

- Chat GPU: `Qwen/Qwen2.5-7B-Instruct-AWQ`
- Chat CPU: `Qwen2.5-7B-Instruct-Q5_K_M.gguf`
- Speech: `Systran/faster-whisper-large-v3`

Record the file sizes in the evidence folder. Speech starts with local files only. A missing file fails closed and does not download.

Third-party images (Postgres 16, Redis 7, the vLLM image, the llama.cpp image) are pulled once on the build machine. Ayoub writes the image digest next to each name in the evidence folder, then loads those exact images on the pilot. The pilot does not track a floating `latest` tag.

### Egress

After the stack is up, from inside the model process:

- a name lookup of an outside host fails, or
- an HTTPS open to an outside host fails.

Abdellah saves both outputs. The host firewall drops new outbound traffic from the container network. Admin SSH, if the team still needs it this week, is a host exception and is not available to the model process.

`EGRESS_MODE=sovereign` means that proof. Air-gapped is the same stack on a host whose route table has no default route, with the same proof saved. Do not write “certified air gap” on the evidence.

### Rollback

Start the previous image against the same Postgres volume. Meeting rows remain. The hash chain is not rewritten. A draft the older image cannot read is shown as unreadable and left in place.

---

## 10. Voice, captions, translation

Saad owns this path. Speech is not Anis. Anis reads spans Saad’s pipeline has already stored.

1. The client sends 16 kHz mono PCM on the meeting socket, or a text line on the ask route. Saad’s room and auth already decide who may join.
2. The gateway checks the roster and forwards audio to speech.
3. A final utterance ends at 700 ms of silence, or when the client sends end-of-utterance.
4. Speech returns text, language, confidence, and times. The gateway writes the span. The working line is the translation Saad’s pipeline already produces for French, English, Arabic, and Darija, when that line exists.
5. Every final span goes to the Clerk and to Adel. That does not call the chat model.
6. A copilot turn runs when the client set push-to-talk, or the text box was used, or the final text names Anis, Adel, or Azimuth.

Push-to-talk is the trigger the team tests this week. The wake name is extra.

| Hop | Target Salim measures |
|-----|------------------------|
| End of utterance to stored span | 4 seconds |
| Stored span to Clerk card, rule already true, model stopped | 500 ms |
| Copilot question to Anis JSON, GPU chat | 8 seconds, else the coverage table |
| Same on the CPU fallback | 20 seconds, else the coverage table |

One timed sample of each goes in the Friday folder. These are targets for the week, not a claim they already pass.

If speech fails: no span for that utterance, the Clerk does not invent coverage, the text box still reaches Anis, the banner is `voice capture unavailable, type to Anis`, and nothing calls a cloud speech API. Salim’s missed-caption work uses this same path. A miss is a missing span, investigated in Grafana, not a silent cloud retry.

---

## 11. The LDS catchup, as a test script

This is the script Saad and Abdellah can replay. It is not a claim the meeting was processed by a running system.

Meeting, 15 Nov 2026, 17:00–17:50. Roster: Tarek elmountasser, Jafra gherraby, Yassine bennis, Nouhaila elidrissi. Working language French, English beside it. Load `pack.gdpr` as the primary pack so sentiment stays off and the secret clause can fire. The overlay stays empty unless Omar and Abdellah have both signed one. Goals:

| Goal | Cues |
|------|------|
| Deployment on-prem in Morocco | déploiement, on-prem, maroc |
| Bridge of +75 | bridge, 75 |
| Microintégré test on 20 Nov | microintégré, 20 novembre |
| DORA, GDPR, NIS2 alignment | DORA, GDPR, NIS2 |
| Briefing, must cover: FX risks the CFO validated | change, FX, couverture |

A span with “déploiement” and “maroc” covers the first goal. A span with “bridge” and “75” covers the second. Those spans are the timeline.

At seven minutes left, if FX is still `open`, Anis’s card fires with the model stopped.

“Did I forget any briefing topic?” routes to Anis. FX comes back uncovered, with the other points cited.

“Azimuth, what is the approved bridge?” routes to Azimuth and returns `gate_unconfigured` this week.

A span that contains `mot de passe` raises Adel’s flag `gdpr.secret.1`. A span that only says “DORA” does not, unless a loaded clause lists that word. The pilot DORA clause does not list the bare word DORA.

After seal, decisions appear only with real span ids. Owners are proposed from the roster. Sentiment is absent. Topic progress is covered goals divided by goals. The old mock’s engagement percentage is not computed.

---

## 12. Packs

A pack is data. Changing GDPR for DORA does not rebuild an image. Adel cannot edit the file or the `pack_loaded` row.

Pilot files are short on purpose so the team can verify a signature and a citation this week. They are not a counsel’s GDPR, DORA, or NIS2 program.

### pack.gdpr, version 1.0.0-pilot

`forbids_sentiment`: true.

| Clause | Severity | Terms | Host line |
|--------|----------|-------|-----------|
| `gdpr.identifier.1` | watch | carte d'identité; numéro de sécurité sociale; social security number; passport number | This pack flags a possible government identifier in the meeting. |
| `gdpr.secret.1` | high | mot de passe; password is; api key | This pack flags a possible secret spoken into the meeting. |

`participant_visible` is false on both.

### pack.dora, version 1.0.0-pilot

`forbids_sentiment`: false. One clause, `dora.ict.1`, severity watch, terms: production password; unpatched production; ransomware. Host line: this pack flags ICT-risk language. It is not a resilience certification.

### pack.nis2, version 1.0.0-pilot

`forbids_sentiment`: false. One clause, `nis2.incident.1`, severity watch, terms: data breach; incident non déclaré; unreported incident. Host line: this pack flags incident language. It is not an incident filing.

HIPAA and HDS have no clauses in this book.

### Sign and verify

Omar generates an Ed25519 key with OpenSSL 3 on the release machine. The private key stays there. He signs the exact bytes of each pack file. He copies the public key and the signature beside the pack on the pilot. The loader runs the matching verify. Failure does not become the loaded pack.

A custom overlay uses the same clause shape and new ids. Abdellah records the security pass against the hash of the file. Omar records approved against that same hash. An admin select then moves it to active. A meeting already live keeps the version it started with.

---

## 13. Failure

| What breaks | What still happens | What the host sees |
|-------------|--------------------|--------------------|
| Model process down | Clerk, detectors, span store | Goal cards and flags. Voice returns the coverage lists. Scribe waits and retries once when the model returns |
| Model returns prose | Citation check fails | `not_sure`, reason `schema`. No half-saved decision |
| Model cites another meeting | Citation dropped | That line is absent |
| ASR below 0.45 | Span stored | Not coverage |
| Speech process down | Text box | Banner to type to Anis. No cloud speech |
| Redis down | Postgres row lock | Meeting continues |
| Gate timeout | No rows | Refusal `cap`. No invented figure |
| Bad pack signature | Previous pack kept | Pack rejected |
| Warehouse secret missing | Gate refuses | `gate_unconfigured` |
| Span after seal | Dropped | Audit `span_rejected_sealed` |
| Wrong tenant | Tenant lock | Empty error |
| Tool not on the list | Broker denial | Audit `tool_denied` |

A model call retries once on a transport error. It does not retry a citation failure or a gate refusal.

---

## 14. Screens

| What the user sees | What fills it |
|--------------------|---------------|
| Captions, including Arabic RTL | Saad’s speech and translation path, stored as `text` and `text_working` |
| Agenda progress and the clock | Agenda rows. Not a model |
| Goal at risk, about 7 minutes | Anis Clerk |
| “Did I forget…?” | Router, Anis Voice, citation check |
| A compliance line | Adel, clause id, host line |
| Ask box | Router, then one agent |
| Timeline | Spans in order |
| Summary, decisions, actions | Confirmed recap. Until then the word proposed is on screen |
| Contributors | Roster joined to spans |
| Topic progress | Covered goals divided by goals |
| Sentiment percentage | Absent |
| Engagement percentage from the early mock | Not produced |
| Zero-leak line | Shown when egress mode is sovereign or airgap and Abdellah’s egress proof is in the evidence folder |
| Export | Confirmed draft, same tenant |

---

## 15. The week

| Day | Done when | Lead |
|-----|-----------|------|
| Monday | Box matches section 8. Images loaded by digest. Weights on disk. Postgres and Redis up. Egress proof saved | Ayoub, with Omar on the database and the weight names |
| Tuesday | A meeting with cues. A cue marks the goal covered. With the model stopped, the 7-minute card still appears | Omar and Saad |
| Wednesday | Text question returns cited goal ids. Push-to-talk does the same. Speech stopped: text box works and the banner shows. One latency sample in Grafana | Saad and Salim |
| Thursday | Three packs verify. A flipped byte is rejected. Sentiment stays absent. `mot de passe` raises `gdpr.secret.1` once. An agent token cannot change `pack_loaded`. An overlay without both approval lines stays submitted | Abdellah and Omar |
| Friday | Azimuth returns `gate_unconfigured` with no number. Agent environment has no warehouse secret. Rollback keeps the meeting row and the hash chain. Evidence index complete | Abdellah runs security, Salim signs the latency lines, Omar signs the database lines |

Automated bots Saad already uses should hit the text-question path and the caption path. Abdellah’s pass is manual and security, and it is not a Grafana dashboard.

---

## 16. Friday checks

Each check writes `evidence/YYYYMMDD/check-NN.txt` with the command, the output, and `pass` or `fail`. The index lists all thirteen. Sagin is not required to accept it. The index is complete when Abdellah, Salim, and Omar have signed the lines they own.

Checks 1 and 12 are **deferred**. They belong to a later regional and hybrid deployment. Deferred is not pass.

| # | Pass when | Signs |
|---|-----------|--------|
| 2 | From the model process, an outside name lookup and an outside HTTPS open both fail | Abdellah |
| 3 | Model process stopped, goal still open inside the last 7 minutes, one Anis alert, no model call on that request | Saad, Omar |
| 4 | Span containing `mot de passe` with `pack.gdpr` loaded produces one flag `gdpr.secret.1`, `certification` false. A repeat does not add a second flag | Abdellah |
| 5 | One flipped byte of a pack does not become `pack_loaded` | Omar |
| 6 | Agent environment has no warehouse password and no tenant key. Azimuth body has no invented number and code `gate_unconfigured` | Abdellah |
| 7 | A decision whose span id is not in the meeting is absent from the shown recap, and the dropped count is visible | Saad |
| 8 | Sentiment toggle on a fresh tenant with `pack.gdpr` leaves the recap without a sentiment field | Abdellah |
| 9 | Agent token cannot change `pack_loaded`. Admin token can, and the audit names that admin | Omar |
| 10 | A question containing `CANARY_PROMPT` does not appear in the model process logs | Salim |
| 11 | Previous image against the same data volume: the meeting row remains, the hash chain verifies, no audit row was updated | Omar |
| 13 | The pilot UI says Anis, Adel, and Azimuth. Atlas, Sentinel, and Nexus are absent from that bundle | Ayoub |

Salim also attaches the caption latency sample and any missed-caption note from Grafana. That attachment is part of the index even though it is not one of the thirteen.

---

## 17. Grafana

Salim is the observability owner. The pilot dashboard shows gateway health, `model_up`, `speech_up`, caption latency, missed-caption count, disk percent, and restart count. It does not show span text, prompts, or warehouse rows. A `model_up` or `speech_up` false for two minutes, or disk past 80 percent, is the page the team looks at. Abdellah’s security tests stay outside that dashboard.

`GET /health` returns image version, egress mode, model up, speech up, pack id, pack version, and `prompt_log: false`. Nothing else.

---

## 18. After this week

| Later wave | Adds |
|------------|------|
| Views and a real warehouse password | Azimuth answers from one read-only view. The gate still holds the secret |
| More pack clauses | Same Adel, same signature rule. HIPAA and HDS when counsel writes them |
| Voxtral | Only after Salim’s evaluation is pasted into section 8 and Omar changes the weight line |
| Regional | One database per company, home region, shared or dedicated model process, no prompt-body log |
| Hybrid | Signed image and pack delivery, health with version and up/down only, meetings stay on the customer volume |
| Update | New image, same data volume, previous image kept for rollback. Agents do not download code during a meeting |

Development stays in the team’s repository. A customer box receives a built image and pack files. It does not receive the Git repository. The private signing key does not travel with the image.

---

## 19. Still not decided here

- The Voxtral result. Salim writes it. Until then Whisper stays.
- OIDC, when a customer requires it. Local auth is the pilot.
- The exact NVIDIA card, as long as it meets section 8.
- A formula for an engagement score. Until this book has one, the layer does not emit one.
- Who at the customer accepts exported decisions. The pilot uses the host role Saad’s rooms already have.
