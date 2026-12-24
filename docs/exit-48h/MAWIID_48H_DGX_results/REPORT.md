# Anis checks on the DGX, 24 December 2026

Run between 11:30 and 11:33 UTC (same as Morocco time), as user `lds`. No service was stopped, restarted or changed.

## Results

| Check | What it tests | Result | Evidence |
|---|---|---|---|
| Preflight | Qwen3 is up and answers | PASS | HTTP 200, lists `qwen3-30b-a3b` ([preflight.txt](preflight.txt)) |
| 10, model side | A question containing the canary does not reach the model logs | **PASS** | HTTP 200, 0 matches in every vLLM log ([check-10.txt](check-10.txt)) |
| 2, model side | Outside name lookup and outside HTTPS both fail | **FAIL** | Name lookup succeeded, HTTPS returned 200 ([check-02.txt](check-02.txt)) |
| 9 remaining Abdellah checks | §11 catchup replay, checks 3, 7, 8, 10 (app side), prompt injection: the ones not yet passed | **NOT RUN** | The scripts are not on this machine ([not-run.txt](not-run.txt)) |
| `live.test.ts` | Confirmation run | **NOT RUN** | Same reason |

## Model

- Qwen3-30B-A3B-AWQ on vLLM 0.17.1, port 8001 on localhost only, tmux session `qwen`.
- It runs on GPU 3 and holds 20,748 MiB there. Voxtral shares that GPU with 18,548 MiB.
- Request logging is off: the command line has `--no-enable-log-requests`.
- The command line and settings match the runbook.

## Notes on the two checks

- **Check 10:** the access log recorded the request (method, path and status), without its text. The Docker logs could not be read, because Docker is not reachable from this container. vLLM writes to `qwen.log`, not to the container output.
- **Check 2:** the test used the same user, network namespace and environment as vLLM. No proxy is set. This is an expected finding on a shared server, and no network setting was changed.

## Why the model looked unreachable at about 10:40

The model did not go down: the process has run without interruption since 9 December. The tunnel from the DGX to the lds staging server was failing and retrying from 10:35 to 10:57 UTC, with "remote port forwarding failed for listen port 18001". It has been connected since then ([tunnel-finding.txt](tunnel-finding.txt)). That message usually means the port was still held on the staging side; this was not checked.

The 9 checks can now be tried again from Saad's laptop.

## GPU snapshot (11:31 UTC)

| GPU | Model | Memory used | Memory total | Utilization |
|---|---|---|---|---|
| 0 | NVIDIA A100-SXM4-40GB | 11718 MiB | 40960 MiB | 0 % |
| 1 | NVIDIA A100-SXM4-40GB | 11360 MiB | 40960 MiB | 0 % |
| 2 | NVIDIA A100-SXM4-40GB | 35636 MiB | 40960 MiB | 0 % |
| 3 | NVIDIA A100-SXM4-40GB | 39311 MiB | 40960 MiB | 0 % |

## Clean exit

This folder was created for the checks and has to be removed after it is copied. Nothing else was written on this machine on purpose; the test request added its normal access and statistics lines to `qwen.log`.
