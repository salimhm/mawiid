# Mawiid DGX caption runbook kit

Companion files for `output/pdf/mawiid-dgx-caption-runbook-v2.pdf`. Copy them instead of retyping commands from the PDF.

| File | Goes to | Used in |
|---|---|---|
| `patches/p1-stt-executor-threads.diff` | repository, through the team's normal review | Phase 2 |
| `patches/p2-voxtral-engine.diff` | repository, through the team's normal review | Phase 2 |
| `preflight.sh` | DGX `/workspace/mawiid-run/` | every worker start (called by `run-worker.sh`) |
| `run-worker.sh` | DGX `/workspace/mawiid-run/` | Phases 6, 7, 8, 10 |
| `run-voxtral.sh` | DGX `/workspace/mawiid-run/` | Phase 4 (adopt in a window), Phase 10 |
| `voxtral-sampler.sh` | DGX `/workspace/mawiid-run/` | Phase 8 |
| `gpu-workers.py` | DGX `/workspace/mawiid-run/` | any time: workers per GPU, from the running process or an env file |
| `tunnel.sh` | DGX `/workspace/mawiid-run/` | Phase 9; Qwen3 port with `QWEN_PORT` in `tunnel.conf` |
| `qwen-download.sh` | DGX `/workspace/mawiid-run/` | AI agents guideline §4.3: download the pinned AWQ build, check it, write `SHA256SUMS` |
| `run-qwen.sh` | DGX `/workspace/mawiid-run/` | AI agents guideline §4.5: Qwen3 on GPU 3, port 8001, beside Voxtral |
| `qwen-smoke.sh` | DGX `/workspace/mawiid-run/`, and the VM | AI agents guideline §4.6–4.7 |
| `env/*.env.example` | DGX `/workspace/mawiid-run/env/` (drop `.example`, `chmod 600`) | Phases 5–10 |
| `env/voxtral.conf.example` | DGX `/workspace/mawiid-run/env/voxtral.conf` | Phase 4 |
| `env/qwen.conf.example` | DGX `/workspace/mawiid-run/env/qwen.conf` (`chmod 600`: it holds the API key) | AI agents guideline §4.4 |
| `env/tunnel.conf.example` | DGX `/workspace/mawiid-run/env/tunnel.conf` | Phase 9 |
| `vm/docker-compose.dgx.yml` | VM `~/mawiid/infra/compose/` | Phase 9 |
| `vm/authorized_keys.template` | VM `~mawiid-tunnel/.ssh/authorized_keys` | Phase 9 |
| `vm/sshd-mawiid-tunnel.conf` | VM: append to the end of `/etc/ssh/sshd_config` | Phase 9 |

The patches:

- **P1** makes the speech-to-text executor size configurable (`MAWIID_STT_EXECUTOR_THREADS`, default 8, so behaviour is unchanged).
- **P2** ports only the Voxtral work from `origin/graphana_promotheus` into `main`: 13 files under `services/ai`. Merging that whole branch would bring in 294 files, most of them test-report logs. P2 applies cleanly to `main`, P1 and P2 stack, and the STT, pipeline and Voxtral tests pass with both applied. Credit the branch authors in the commit message.

Copy the scripts to the DGX from the repository root:

```sh
scp -r output/dgx-runbook-kit/{preflight.sh,run-worker.sh,run-voxtral.sh,voxtral-sampler.sh,tunnel.sh,gpu-workers.py,qwen-download.sh,run-qwen.sh,qwen-smoke.sh,env} <dgx-ssh-target>:/workspace/mawiid-run/
```

The env files hold secrets once filled in. Keep them on the DGX only, `chmod 600`, and never commit them.

## Qwen3 for the agents (AI agents guideline MVP1)

On the DGX, after Voxtral is up:

```sh
cp env/qwen.conf.example env/qwen.conf && chmod 600 env/qwen.conf   # pin QWEN_REPO/QWEN_REVISION, set QWEN_API_KEY
python3 -m venv /workspace/venvs/qwen
/workspace/venvs/qwen/bin/pip install "vllm==$("$VOXTRAL_VENV/bin/vllm" --version)"   # same version as Voxtral, 0.8.5 or later
./qwen-download.sh                       # or copy the folder offline, then ./qwen-download.sh --verify
tmux new -d -s qwen /workspace/mawiid-run/run-qwen.sh
./qwen-smoke.sh                          # after "Application startup complete" in logs/qwen.log
./voxtral-sampler.sh <out dir> 5 8001    # the sampler works for Qwen3 too
```

Then add `QWEN_PORT=8001` to `env/tunnel.conf`, restart the tunnel, and from the VM:
`QWEN_API_KEY=<key> ./qwen-smoke.sh http://172.17.0.1:8001/v1`.
`run-voxtral.sh` ignores the Qwen3 server when it checks for a running vLLM.
