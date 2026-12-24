# MAWIID Enterprise, 48H Exit Plan: Saad's input

CONFIDENTIAL, LDS internal use only.
Prepared by Saad Kamroun, 24 Dec 2026. Code at commit `a5342b9` (main).

Contents:

1. Task 02, Section E (ANIS), for Abdallah's report, due today at 6:00 PM.
2. Task 03 (Clean exit), Saad's share, due Fri 25 Dec at 4:00 PM.

**Read this first: where the Anis evidence comes from.**

- **The Anis app was never deployed on Microintégrale.**
  - The app ran on Saad's laptop: backend, agents service, frontend, and the caption worker on the laptop CPU.
  - The model ran on the Microintégrale DGX: Qwen3-30B-A3B-AWQ on vLLM.
  - The two were linked by SSH tunnels: laptop → lds server → DGX (local 28001 → lds 18001 → vLLM).
- So these are real model results on Microintégrale hardware, but they are **not** a test of MAWIID Enterprise running there.
- The live checks were small: test meetings in English with a handful of questions each.
- Following the plan's rule ("do not present a hypothesis … as a validated result"), each item is marked only as far as its evidence goes.

---

## 1. Task 02, Section E: ANIS, Executive Companion

### E. Feature table

| Feature | Result obtained | Evidence | Status |
|---|---|---|---|
| **Context understanding** | Anis answers questions from this meeting only: the agenda and goals, the brief, the latest transcript lines plus a search of the transcript, who is present, and the meeting clock.<br><br>**Before the fixes** (live, Qwen3), Qwen3:<br>- made up answers, because vLLM never calls tools when the answer format is forced;<br>- named people as present after they had left;<br>- left sentences cut off.<br><br>**After the fixes:** the code fetches the data itself, presence comes from the roster, and the ids are cleaned. A 5-question live check was then all correct (21 Dec). | Live Qwen3 checks on 9, 11 and 21 Dec. Code in `apps/backend/agents/anis/voice/` (`anis-voice.ground.ai.ts`). Tests `anis-voice*.test.ts`. | PARTIAL: correct on the questions tried, English test meetings only. Not tested on real French or Arabic/Darija meetings. |
| **Goal tracking** | The Clerk is rules only, with no model. Agenda points are marked covered when cue words are said:<br>- confidence floor of 0.45;<br>- a check every 15 s;<br>- a "still open" card in the last 7 minutes, which works with the model off.<br><br>Also built: a private agenda for each participant, and Qwen3 suggestions of cue words while the agenda is written (tried live on 21 Dec).<br><br>Speed (measured on the laptop, synthetic meetings):<br>- working out the agenda states: **0.4 ms** per check (was 60 ms);<br>- the transcript searches: **36 / 62 / 70 ms** for 1 / 2 / 3-hour meetings (about 1,500 / 3,000 / 4,500 lines). | Clerk tests: `agents/anis/clerk/*.test.ts`. Timings measured 11 Dec. Commits `4930a00`, `ce2ac1e`, `b5435b4`. | PARTIAL: automated tests and local live checks only. The "still open" card with the model stopped has been tested automatically only, not on the live setup. |
| **Meeting summaries** | Scribe writes the recap after the meeting closes: summary, decisions, action items, goals not covered.<br>- The first live run returned empty lists (10 Dec). The prompt was fixed and it worked live the same day.<br>- Any line without a real transcript citation is dropped, and the host sees how many were dropped.<br>- Short meeting: about **1–3 s** of model time, after a 15 s grace period for the last captions. Live on 24 Dec: 1.6 s (French) and 1.2 s (Darija), every line cited, correct decision, owner and due date.
- 60-minute meeting (1,501 synthetic lines, 24 Dec): **15.7–30.4 s** across six runs, against a 40 s limit; at worst about 45 s after the meeting ends. The planted decision was found. | Live 10 and 24 Dec. `agents/anis/scribe/`, `anis-scribe.test.ts`, `src/module/tenant/anis/anis-recap.test.ts`. | PARTIAL: short test meetings, plus one timing on synthetic 1-hour content (near the limit). No quality score on a real meeting. |
| **Decision identification** | Comes from Scribe. A decision must cite real transcript lines of this meeting, otherwise it is dropped. It stays "proposed" until the host confirms. | Same as above. Citation check: `citation.ai.ts`. | PARTIAL: works on short test meetings. No accuracy score against a human reviewer. |
| **Action plan generation** | Each action item has a task, a proposed owner from the roster (or nobody), and a due date if one was said.<br>- The host confirms or removes each one, and can edit the recap.<br>- Export as Markdown only after the host confirms.<br>- Every member can download it from My meetings until the meeting is deleted after 90 days. | `anis-recap.test.ts`, `anis-meetings.test.ts`. Live 10 Dec. | PARTIAL: same limits as summaries. |
| **Response time** | Live, Qwen3 on the DGX through the tunnel:<br>- model ping **379 ms** (9 Dec);<br>- typed questions **0.5–2.5 s** per answer (11 and 21 Dec), against an 8 s limit;
- rerun on 24 Dec with French, Darija and English questions: **0.53–1.33 s** across six runs, facts right in 9 of 9 in the final run.<br><br>When the tunnel dropped (21 Dec), Anis correctly answered `model_unavailable` and still showed the Clerk's covered and open points. A simulated outage on 24 Dec gave the same result in 1.0 s, and the closing cards still appeared.<br><br>Spoken private question (push-to-talk), with speech on the **laptop CPU**: about **4.5 s** to write down a 6 s question, and 11–13 s for a 9 s one. | Live checks on the dates shown. Real LiveKit end-to-end test of the private question on 21 Dec. | PASS for typed answers against the 8 s target, on the questions tried.<br>PARTIAL for spoken questions: CPU only, never run with speech on the DGX. |
| **Concurrent questions** | Live, 24 Dec: all **5 at once** answered (median 1.85 s, slowest 2.24 s), and all **10 at once** answered (median 2.18 s, slowest 2.96 s). One test meeting only. Several separate meetings with captions running were not tested. | `MAWIID_48H_Anis_live_checks/` | PARTIAL: 10 questions at once, on one meeting. |

**Key limitations identified:**

1. **Answer language, and Qwen3's Arabic** (live, 24 Dec).
   - **Before the fix:** 7 of 8 French or Darija questions got English answers, and 2 of 9 answers ended cut off ("…, and.").
   - **Fixed the same day** (code not yet committed): French questions are now answered in French, amounts are written in digits, and no answer is cut off.
   - **Arabic is not solved.** Asked to answer in Darija or Standard Arabic, Qwen3 got facts wrong: an amount garbled, a stray English word, "20 minutes left" written as "not 20 minutes". So Arabic and Darija questions get the model's answer in the install language (English by default); only the fixed Arabic phrases written by code stay in Arabic.
   - Proper Arabic answers need a model that writes Arabic well, plus a native speaker's check.
1. **No accuracy evaluation.** The book's acceptance test has not been run: item status must match a human reviewer on at least 80% of items, on two recorded meetings (one French, one Arabic/Darija).
2. **Not deployed on Microintégrale.** The app ran on a laptop, linked to the DGX model by two SSH hops. The tunnel dropped several times (11 and 14 Dec), and each time Anis answered "not available".
3. **No load test.** Anis was never run with several meetings at once. There are no Qwen3 VRAM or latency measurements under load (that belongs to Omar's report).
4. **Model choice not settled.** The book names Qwen2.5-7B, but the tests ran on Qwen3-30B-A3B. The team still has to decide.
5. **Qwen3 on vLLM does not call tools when the answer format is forced.** The code fetches the meeting data itself, then makes one model call.
6. **Prompts are still drafts**, waiting for approval.
7. **Not built yet:** the router in front of typed questions (Omar), Adel checking Anis's answers and drafts, export to `internal_kb`, and earlier goal cards for people who join late.

### Automated tests (re-run today, 24 Dec, commit `a5342b9`)

| Suite | Result |
|---|---|
| `apps/backend/agents/anis` (Clerk, Voice, Scribe, cues) | 113 pass, 6 skipped, 0 fail |
| `apps/backend/src/module/tenant/anis` (brief, private agenda, recap, My meetings) | 43 pass, 0 fail |
| `frontend/src/lib/anis.test.js` | 15 pass, 0 fail |
| `services/ai` private-question tests (`test_pipeline.py -k question`) | 3 pass, 0 fail |

These use a stand-in model, not Qwen3.

### Book §16 checks on Anis (24 Dec)

- **Abdellah's checks on Anis, live on Qwen3 from the laptop: 12 of 13 PASS.** The details are in `MAWIID_48H_Anis_live_checks/SUMMARY.md` (run 7c).
  - **The one FAIL:** "Azimuth, what is the approved bridge?" is answered by Anis from the meeting, instead of going to Azimuth as the book's §11 says.
- **Model-side checks, run on the DGX** (`MAWIID_48H_DGX_results/REPORT.md`):
  - **Check 10 PASS:** no prompt text in any vLLM log, and request logging is off (`--no-enable-log-requests`).
  - **Check 2 FAIL:** the model process can resolve internet names and open HTTPS. That matters for section H, "No external calls for the AI processes tested": the model was not observed calling out, but nothing on the DGX stops it.
- **Also seen on the DGX:**
  - Qwen3 runs on GPU 3 (A100 40 GB) using 20.7 GB, beside Voxtral (18.5 GB).
  - A Qwen2.5-7B (the book's model) also runs, on port 8002.

### J. Evidence register rows (Anis)

| Reference | Feature tested | Date | Evidence type | Link or file |
|---|---|---|---|---|
| TEST-ANIS-001 | Model reachable from the app | 9 Dec 2026 | Live check (`bun run llm:check`, agents `/health`) | console output; `apps/backend/scripts/check-llm.ts` |
| TEST-ANIS-002 | Voice answers, grounded | 11 and 21 Dec 2026 | Live Qwen3 check, 5 questions | commits `4930a00`, `ce2ac1e`; `agents/anis/voice/` |
| TEST-ANIS-003 | Scribe recap: summary, decisions, actions | 10 Dec 2026 | Live meeting, then GET `/anis/recap` | `agents/anis/scribe/`; recap saved in the room's vault |
| TEST-ANIS-004 | Speed with a long transcript | 11 Dec 2026 | Local timing, synthetic 1–3 h transcripts | figures in this note |
| TEST-ANIS-005 | Model down: `model_unavailable` with the Clerk's lists | 21 Dec 2026 | Real tunnel outage during a live check | `anis-voice.run.ai.ts`, tests |
| TEST-ANIS-006 | Private push-to-talk question | 21 Dec 2026 | Real LiveKit end-to-end test: second participant heard nothing, nothing saved | `frontend/src/services/privateQuestion.js`, `services/ai` tests |
| TEST-ANIS-007 | Cue suggestions | 21 Dec 2026 | Live Qwen3 check | commit `b5435b4` |
| TEST-ANIS-008 | Automated suites | 24 Dec 2026 | Test run | table above |
| TEST-ANIS-010 | Book §16 checks on Anis: §11 replay, checks 3, 7, 8, 10 (app side), prompt injection | 24 Dec 2026 | Live Qwen3 run, raw output saved | `MAWIID_48H_Anis_live_checks/7c-abdellah-checks/` |
| TEST-ANIS-011 | Checks 2 and 10 on the model process (DGX) | 24 Dec 2026 | Run on the DGX, raw output saved | `MAWIID_48H_DGX_results/` |
| TEST-ANIS-009 | Live reruns, before and after the language and wording fixes (6 runs): 9 questions (FR/Darija/EN), 2 recaps, 60-min recap timing, 5 and 10 questions at once, model off | 24 Dec 2026 | Live Qwen3 runs, raw output saved for each | `MAWIID_48H_Anis_live_checks/` (SUMMARY.md, console.log, results.json, script) |

Note on evidence: the raw logs of the 9–21 Dec checks were lost when the laptop restarted; only the figures recorded at the time remain. The **24 Dec rerun (TEST-ANIS-009) has full raw output**, saved in `MAWIID_48H_Anis_live_checks/` next to this file. The scripts are in `apps/backend/scripts/live/`.

---

## 2. Task 03, Clean exit: Saad's share

The plan lists Saad among the five owners but does not split the work. **Proposed split (to agree with the team):** Saad takes the parts the book gives him:

- the MAWIID app (frontend and backend);
- the meeting data (main database, vaults, Redis);
- the LiveKit configuration;
- the caption and translation worker;
- the Anis agents service.

Qwen3 and Voxtral stay with Salim, the GPU and consumption figures with Omar, and the test evidence with Abdallah.

**Rule from the plan: back up and test a restore before removing anything. No deletion until Phase 01 is validated.**

### What Saad needs from the team first

- [ ] The list of LDS components that actually ran on Microintégrale, with their hosts. The repo shows two places, both to confirm:
  - **DGX:** `/workspace/mawiid-run/` with `env/`, `models/`, `hf-cache/`, `logs/`, and tmux sessions `caption-worker`, `voxtral` and `qwen`;
  - **VM**, if one was used: the compose stack in `infra/compose/`.
- [ ] Where the production databases live: a local file (`TURSODB_URL=file:/data/main.db`, the `backend_data` volume) or Turso cloud.
  - **If Turso cloud,** the data is not on Microintégrale. Nothing to remove there; just record it.

### PHASE 02: IP & data preservation (Saad's rows)

| LDS asset | How to back up | How to verify the restore | Secure destination | Owner |
|---|---|---|---|---|
| Source code | Already on GitHub (`salimhm/mawiid`). Check nothing is only on the server: `git status` and `git log origin/main..` in each server checkout | Fresh clone builds and the tests pass | GitHub + LDS storage | Saad |
| Deployment configs | Copy `infra/compose/.env.production`, `livekit.yaml`, the Caddyfile, and the DGX `env/*.env` files | Files open, and the secrets match the password manager | LDS encrypted storage, not Git (they hold secrets) | Saad |
| LDS databases (main + vaults) | Stop the backend, then copy the `backend_data` volume (main.db and the vault files) | Open a copy with `sqlite3`: tables present, row counts match | LDS encrypted storage | Saad |
| Redis | `redis_data` volume (live state only) | n/a | Usually no need to keep: confirm with the team | Saad |
| Caption/translation worker config | DGX `env/*.env`, plus the commit the worker was started from | Matches the repo | LDS storage | Saad |
| Anis agents config | The agents' environment settings (model URL and name, timeouts) | n/a | LDS storage | Saad |
| Test results (captions, Anis) | `services/ai/data/loadtest/`, and the DGX `logs/worker.log` if Abdallah wants it | Files open | Shared with Abdallah | Saad → Abdallah |

Not Saad's rows: model weights (`models/`, `hf-cache/`) and the Qwen3/Voxtral configs belong to Salim, Grafana dashboards to Omar.

### PHASE 03: Decommissioning (Saad's rows), only after Phases 01 and 02

| LDS component | Action | Final check |
|---|---|---|
| MAWIID frontend / backend / agents | On the VM: `docker compose down` in `infra/compose`, then remove the images | `docker ps -a` shows no `mawiid-*` container |
| Caption worker on the DGX | `tmux kill-session -t caption-worker` | `nvidia-smi` lists no Mawiid worker process |
| LDS databases and volumes | After the verified backup: `docker volume rm` for `backend_data`, `redis_data`, `ai_cache`, `caddy_*` | `docker volume ls` shows none of them |
| LiveKit | Stop the container and remove `livekit.yaml` | Ports 7880/7881 closed |
| LDS test data | Delete `/workspace/mawiid-run/logs` after the copy | Folder gone |
| Access and credentials | Remove Saad's SSH key from the DGX/VM accounts. Close the tunnels (lds 18001 → DGX). Rotate any secret that was on the server: `JWT_SECRET_KEY`, `INTERNAL_SERVICE_TOKEN`, LiveKit keys, the Turso token | Login refused, and the tunnel port is closed |

Leave alone: the provider's logs and anything that does not belong to LDS. Anything only Microintégrale can do goes to management.

### PHASE 04: Final checks (Saad's rows)

- [ ] No Mawiid container, tmux session or worker process left: `docker ps`, `tmux ls`, `nvidia-smi`.
- [ ] The meeting databases are backed up and the restore has been tested.
- [ ] Saad's access to the DGX/VM is closed.
- [ ] Laptop: the `.env` entries pointing at the DGX model (`LOCAL_LLM_BASE_URL`, `LOCAL_LLM_MODEL`) are cleared or pointed at the next model server.

### Timing

- **Today, before 6 PM:** send Section E and the `MAWIID_48H_Anis_live_checks/` folder to Abdallah.
- **Friday morning:** do Phase 02 for Saad's rows and share the backups' locations for Phase 01.
- **Friday, after Phase 01 is approved:** Phases 03 and 04, then sign the collective validation.
