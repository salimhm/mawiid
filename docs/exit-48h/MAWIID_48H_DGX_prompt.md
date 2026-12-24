You are helping Saad Kamroun (Mawiid team, LaedX Digital Studio) finish the Anis test evidence for the
MAWIID Enterprise 48H exit plan. You are on the DGX at Microintégrale, which LDS is leaving on Friday
25 Dec 2026 at 4:00 PM Morocco time. This machine is shared and belongs to the provider. Work
carefully and leave things as you found them.

## Ground rules (do not break these)

- **Read-only on the services.** Do not stop, restart, reconfigure or kill anything: vLLM/Qwen3, Voxtral, the caption worker, tmux sessions, containers, GPUs. If the model is down, report it and stop; do not try to bring it up.
- **Delete, edit or move nothing outside your own output folder.** Make no firewall, network, sshd or system changes. Install no system packages (no `sudo`).
- **Never print, copy or write secrets** (API keys, tokens, `.env` values) into outputs. Write `<redacted>` instead.
- **Don't commit, push or contact anyone.** Do not send data off this machine.
- **Report honestly.** "Not run" and "fail" are valid results; a check only passes on real evidence. If something is unclear, stop and ask Saad instead of guessing.

## Context

- **The model:** Qwen3-30B-A3B-AWQ on vLLM. The team's runbook puts it in `/workspace/mawiid-run/` (start script `run-qwen.sh`, settings in `env/qwen.conf`, tmux session `qwen`, port 8001, served name `qwen3-30b-a3b`). Confirm all of this; don't assume it.
- **The app:** Mawiid's backend (Bun, TypeScript) is in the `mawiid` repository, branch `main` (it has the 24 Dec Anis fixes, the check scripts and the merge fix). The Anis code is under `apps/backend/agents/anis/`.
- **The check scripts** are in `apps/backend/scripts/live/`:
  - `live.test.ts`: Clerk, Voice questions in French/Darija/English, Scribe recaps, 5 and 10 questions at once, model off.
  - `abdellah.test.ts`: the book's checks that Abdellah owns on Anis: §11 LDS catchup replay, checks 3, 7, 8 and 10 (app side), and prompt injection.
  - Both skip unless `LIVE_OUT` is set. They read the model from `LOCAL_LLM_BASE_URL`, `LOCAL_LLM_BASE_API_KEY` and `LOCAL_LLM_MODEL`.
- **Already done from Saad's laptop through an SSH tunnel** (results in the repo under `docs/exit-48h/`):
  - all of `live.test.ts`;
  - 4 of 13 Abdellah checks.
  The other 9 could not run because the model became unreachable (from the lds server too) at about 10:40 on 24 Dec.
- **Evidence format (MAWIID-AI-BOOK §16):** one file per check, `evidence/YYYYMMDD/check-NN.txt`, holding the command, the output, and `pass` or `fail`.

## Tasks, in order

Make one output folder, for example `~/anis-evidence-20261224/`, and put everything there.

### 1. Preflight (read-only)

- Is vLLM up?
  - `ps -eo pid,user,etime,args | grep -i "vllm serve"`, then `tmux ls`.
  - `curl -s -m 10 http://127.0.0.1:8001/v1/models` with the API key from `env/qwen.conf` (don't print it). It should list `qwen3-30b-a3b`.
- Snapshot the GPUs: `nvidia-smi --query-gpu=index,name,memory.used,memory.total,utilization.gpu --format=csv`, plus `nvidia-smi --query-compute-apps=pid,process_name,used_memory --format=csv`.
- Record which GPU Qwen3 uses and its VRAM.
- If the model is down or doesn't answer: write that down, stop, and tell Saad. Don't restart it.

### 2. The 9 remaining Abdellah checks (needs the model up)

- If Bun and a checkout of the repo (branch `main`, with the latest Anis commits) are already on this machine, run from `apps/backend`:
  `LIVE_OUT=<out>/abdellah bun test --env-file=<env file you create in your output folder with only the three LOCAL_LLM_* values> --timeout 900000 scripts/live/abdellah.test.ts`
  Then do the same for `scripts/live/live.test.ts` into `<out>/live`, as a confirmation run.
- If Bun or the repo is missing, don't install anything. Report it. These two scripts can also be rerun from Saad's laptop once the model answers, so they don't depend on you.
- Report each check line, PASS or FAIL, from `console.log`.
- If a line says "MODEL UNREACHABLE", that check did **not** pass.

### 3. Check 10, model side (book §16)

"A question containing `CANARY_PROMPT` does not appear in the model process logs."

- Make a unique canary, such as `CANARY_PROMPT_<8 random hex>`.
- Send one chat completion to vLLM whose user message contains it. Use the scripts in step 2 if they ran, or a direct `curl` to `/v1/chat/completions`.
- Then search every log of the vLLM process for the canary:
  - the tmux pane history: `tmux capture-pane -p -S - -t qwen`;
  - any log files `run-qwen.sh` writes (check the script);
  - `/workspace/mawiid-run/logs/`;
  - the user journal, if vLLM runs as a service: `journalctl --user`;
  - `docker logs <container>`, if it runs in a container.
- Also record vLLM's version (`vllm --version`, or `pip show vllm` in its venv) and its full command line. Say whether request logging is off. The flag differs by version (`--disable-log-requests` on older versions; newer ones need `--enable-log-requests` to turn it on), so check the version's `--help`.
- **PASS** only if the canary appears in no log.

### 4. Check 2, model side (book §16)

"From the model process, an outside name lookup and an outside HTTPS open both fail."

- Run these as the same user and in the same environment as vLLM: its venv, or `docker exec` into its container if it has one:
  - `getent hosts example.com`
  - `curl -sS -m 8 -o /dev/null -w '%{http_code}' https://example.com`
- **PASS** only if both fail.
- If they succeed, record **FAIL**. That's an expected finding on a shared server, not something to fix. Don't change any network setting.

### 5. Report

- Write `<out>/REPORT.md` with:
  - a table of every check: number, what it tests, PASS / FAIL / NOT RUN, one line of evidence;
  - the GPU snapshot;
  - anything you could not do, and why.
- List the files in `<out>` so Saad can copy the folder off this machine (for example with `scp -r`).
- Do not delete the folder: Saad copies it, then removes it as part of the clean exit.

Finish by telling Saad, in a few lines: what passed, what failed, what was not run, and where the folder is.
