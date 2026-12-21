# MAWiiD Backlog 1 Test Report (16–20 Nov 2026)

Nov 19, 2026 · @Saad

We cannot yet say how far MAWiiD goes on the DGX: no test has run there, because the VM we received has no GPU and is not reachable yet. What is proven so far comes from a CPU-only laptop, where live translation misses the 3 s limit with a single speaker (p95 6.5 s, p50 1.7 s).

- **Tested and validated:** 3 security fixes, each with a regression test (backend 267/267 pass on 19 Nov); the load-test tooling, now measuring every caption to the stage.
- **Measured, laptop only:** delay rises from p50 1.7 s with 1 speaker to 15.9 s with 5; captions lost reach 31 %; CPU 87–98 % busy from 2 speakers.
- **Still to fix:** no GPU on the target VM, and one database token that opens every customer's data (both critical).
- **Not tested yet:** 5 and 10 users for 1 h+, rooms per worker, GPU scaling, cost per meeting-hour, live pentest, video load. About 8 hours of runs once GPU access exists.

## 1. Tests performed

No test has run on the target infrastructure yet: the MicroIntégrale VM was delivered on 19 Nov without GPU, and its network route is not open to us yet. Every performance number in this report comes from a development laptop and is labelled as such.

| Requested test | Status | What was actually run | Where |
| --- | --- | --- | --- |
| Load, 5 concurrent users, 1 h+ | Not done | 5 bots for 15 min, ramping 1 → 5 talking at once (3 min per step) | Laptop, CPU only |
| Load, 10 concurrent users, 1 h+ | Not done | Nothing | — |
| Translation latency | Partial | Every caption timed end to end, split into speech-to-text, queue and translation time | Laptop, CPU only |
| Multi-tenancy (rooms per worker) | Not done | Nothing under load; tenant isolation checked by code review and unit tests only | — |
| Resource consumption | Partial | CPU and memory sampled every 5 s during the 15 min run | Laptop |
| Security fixes | Validated | 3 vulnerabilities fixed, each with a regression test; full backend suite re-run | Code + tests |
| Security, live pentest | Partial | Code review done; the 7-point checklist against a deployed server not run | — |
| Infrastructure cost | Not done | Nothing: it needs the rooms-per-worker number from the target server | — |
| Video (SFU) load | Not done | Nothing: the bots send audio only | — |

Test environment for the measured rows: Intel Core i5-1245U (12 threads), 16 GB RAM, no GPU; Whisper `small` and MADLAD-400 `3b` on CPU; LiveKit, Redis and the AI worker on the same machine.

## 2. Measured results

On a CPU-only laptop, MAWiiD does not meet the limit at any load: p95 caption delay is 6.5 s with one person talking (limit 3 s). These numbers show where the time goes; they do not show the DGX's limits, which are still unmeasured.

&#91;embedded content: room\_loadtest.py run 395d52, 17 Nov 2026, 15 min, 780 captions timed (services/ai/data/loadtest/local-ramp)\]

| People talking at once | Captions expected | Lost or > 20 s late | Speech-to-text p95 | Translation p95 | Queue p95 |
| --- | --- | --- | --- | --- | --- |
| 1 | 60 | 0 % | 2.2 s | 6.7 s | 0.0 s |
| 2 | 136 | 2.9 % | 4.8 s | 7.2 s | 0.0 s |
| 3 | 188 | 7.4 % | 13.0 s | 10.2 s | 0.0 s |
| 4 | 264 | 22.7 % | 15.5 s | 26.6 s | 6.4 s |
| 5 | 304 | 30.9 % | 15.6 s | 13.2 s | 0.0 s |

- **Where the delay comes from.** With one speaker, translation is the slow stage (6.7 s p95 vs 2.2 s for speech-to-text). From two speakers, speech-to-text grows fastest (2.2 s → 15.6 s p95) because both models compete for the same CPU.
- **Not a code bottleneck.** Queue time stays at 0 s p95 except at 4 speakers: phrases do not wait behind each other; each model call itself gets slower.
- **Breaking point on this machine.** p50 is still 1.7 s with one speaker and reaches 4.4 s with two; 2 % loss is crossed at 2 speakers. Most “lost” captions at 3+ speakers arrived late (delays reach 24–27 s, cut-off 20 s), not never.
- **Resources.** CPU was 87–98 % busy for the whole run from two speakers on. Machine memory rose by 1.2 GB (10.5 → 11.7 GB used); the AI worker alone held about 6.7 GB.
- **Stability.** The worker did not crash or disconnect in the 15 min run or the two 3 min smoke runs. Stability over one hour is untested.
- **Cost.** Not measured: cost per meeting-hour needs the number of rooms one worker carries on the target server.

## 3. Vulnerabilities identified and fixed

Four issues were fixed this week; three are security fixes, each with a test that fails on the old code. Retest on 19 Nov: backend suite 267 of 267 tests pass, and the login test file 77 of 77. None of the fixes is deployed on the target server yet.

| # | Issue | Severity | Fix | Retest result |
| --- | --- | --- | --- | --- |
| 1 | Login limit bypass: the 10-attempt limit was checked before the password hash and counted after, so a parallel burst had every guess tried | High | Attempt counted first, atomically | Burst of 30 parallel guesses: 30 tried before, exactly 10 after |
| 2 | Internal routes public: `/api/transcript/internal`, `/api/webhook/livekit` and `/api/openapi` (full API map) reachable from the internet | High | Caddy answers 404 for them; LiveKit and the AI worker call the backend directly | Caddy config validated; no client uses these routes. Live 404 check pending deployment |
| 3 | Permanent lockout: rate-limit counters set before their expiry, so a crash in between leaves a key that never expires | Medium | Expiry set first (`SET NX EX`), then increment | Covered by the backend suite (267/267) |
| 4 | Translation uses one GPU: every speaker in every room queues on GPU 0 | Performance | Opt-in settings spread Whisper and MADLAD over several GPUs | AI tests pass (161); effect not measured, no GPU available |

The load-test tool itself had a measurement bug, fixed on 17 Nov: trailing silence in the test clips made 21 % of captions look lost in the first run. After the fix, the same run lost 0 of 64.

## 4. Outstanding issues

Two issues block a production claim: no GPU to run the AI on, and one database token that opens every customer's data. Fix times are our estimates in working days.

| Issue | Type | Severity | Impact | Fix | Estimate |
| --- | --- | --- | --- | --- | --- |
| No GPU on the target VM (4 vCPU, 8 GB) | Infrastructure | Critical | On CPU, captions miss the 3 s limit with one speaker (section 2); the 8 GB VM cannot hold the AI worker with the rest of the stack | GPU passthrough to the VM, or run the AI in the LDS GPU environment | Depends on MicroIntégrale; 0.5 day of setup once available |
| One Turso group token opens every tenant database | Security | Critical | Customer isolation relies only on backend code; a leaked token or compromised backend exposes all customers | One token per tenant database | 3–5 days |
| Live pentest not run | Security | High | Fixes 1–3 and the 7-point checklist are unverified on a deployed server | Run the checklist once a server is reachable | 1 day |
| More than 100 active tenants cut a database connection mid-query | Bug | Medium | Errors for customers when the 101st tenant becomes active | Close only idle clients, or raise the limit | 1 day |
| Anyone can lock a known user out for 15 min with 10 wrong passwords | Security | Medium | Targeted denial of service on accounts | Add a per-IP limit or CAPTCHA after several failures | 1–2 days |
| Speech-to-text and translation share one machine's compute | Performance | Medium | Under load, single translation calls took up to 30 s on CPU; one slow call holds that speaker's captions | Separate GPUs per model (settings exist, untested) | Measure first: run F |
| API accepts requests from any origin (CORS) | Security | Low | Low while login uses a header, not a cookie | Allow only the app's domain | 0.5 day |
| Load-test tool: past the breaking point, a late caption can be paired with the next clip | Tooling | Low | Delays far above the limit read lower than they are; the breaking point itself is not affected | Match captions using the stage timings | 0.5 day |
| One AI test already failing before this week | Bug | Low | None in production; a test helper does not match the current code | Update the test helper | 0.5 day |

## 5. Tests not completed

Every test on the target infrastructure is outstanding for one reason: we have had no server with a GPU that we can reach. The tools are ready; the full set needs about 8 hours of run time once access exists.

| Test | Why not done | Run time needed | When |
| --- | --- | --- | --- |
| 5 users, 1 h+ (R5 ramp, then 1 h confirmation) | No reachable GPU server | 2 h | First day of GPU access |
| 10 users, 1 h+ (R10 ramp, then 1 h confirmation) | Same | 2 h 10 min | First day of GPU access |
| Breaking point on target hardware | Same; the laptop breaks at 1 speaker, which says nothing about an A100 | Included in R5/R10 | First day of GPU access |
| Multi-tenancy: rooms per worker (run E) | Same | 2 h | Second day |
| Several GPUs and the 3b vs 10b model (runs F, G) | Same | 2 h | Second day |
| Infrastructure cost per meeting-hour | Needs run E's rooms-per-worker number | Calculation only | After run E |
| Live pentest (7 checks) | No deployed server reachable | 1 day | As soon as the VM route opens; no GPU needed |
| Video load (`lk load-test`) | Bots send audio only; the LiveKit CLI is not set up yet | Runs alongside R10 | With R10 |

### MicroIntégrale feedback

- **19 Nov: VM delivered without GPU.** Ubuntu 24.04, 4 vCPU, 8 GB RAM, 80 GB disk, Docker. Their note: “GPU access is not currently configured inside the VM.” It has no public IP and is separate from our existing LDS GPU environment.
- **Access not yet working.** The jump route into the VM is “to be validated by MicroIntégrale”; from our workstation, the DGX (100.66.229.114) is not yet visible on Tailscale.
- **What we need from them:** GPU passthrough (1–2 A100 or a MIG slice), or permission to run the AI test in the LDS GPU environment; about 32 GB RAM for the VM; Tailscale access for our workstation.
- **Weekend testing:** open question — their answer to the weekend-exception request is not recorded here yet.

## Appendix: method and data

- **Tool.** `services/ai/scripts/room_loadtest.py`: bots join a real LiveKit room and speak FLEURS recordings (French, English, Arabic) at real-time pace; each reads captions in another language, so every phrase is translated. The real AI worker is dispatched, as in production.
- **Delay measured.** From the end of a speaker's speech to a listener receiving the final caption. It includes the 0.5 s pause detection and the 1.5 s hold for unfinished sentences. With `MAWIID_STAGE_TIMINGS=1`, each caption also carries its speech-to-text, queue and translation times.
- **Limits (“breaks”).** p95 delay above 3 s, more than 2 % of captions lost (no caption within 20 s), or p50 rising 5 minutes in a row.
- **Ramp mode.** One run raises the number of people talking at once step by step and reports the last step within the limits and the first one past them.
- **Resources.** `services/ai/scripts/resource_sampler.sh`: CPU, memory, GPU and per-container use every 5 s.
- **Data.** `services/ai/data/loadtest/local-ramp/` (summary.json, captions.csv, clips.csv, host.csv). Runbook: `docs/backlog-1-stress-security.md`.
- **Code.** Branch `security_test`. Security fixes in commit `f031807`; the ramp mode, stage timings and measurement fix are not committed yet.
