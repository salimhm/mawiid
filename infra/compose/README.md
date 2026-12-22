# Mawiid single-VPS deployment

This Docker Compose bundle deploys the production Mawiid web app, API, Redis, and a self-hosted LiveKit server on one Debian VPS.

## Sovereign pilot on a DGX-backed VM

Use the pilot overlay on a VM with the allocated DGX GPU visible to Docker. The overlay uses PostgreSQL 16 for `lds-pilot-1`, Qwen2.5 7B AWQ, and the tenant-wide audit chain. Start with a fresh `mawiid` database and an approved pilot account. The existing libSQL volumes are separate from the pilot volume.

1. Copy `.env.pilot.example` to `.env.pilot` for the individual database logins and model settings. Keep the shared `.env.production` specific to this installation and free of database credentials. Load the Redis 7, PostgreSQL 16, and vLLM images by digest and stage the Qwen and Whisper model folders offline. Set `AI_CUDA=0` and use the same gate token in `.env.agents` and `.env.gate`. Keep the warehouse settings empty.
2. Run the existing LiveKit config renderer. Use Compose 2.24.4 or newer with `--env-file .env.production --env-file .env.pilot -p mawiid-pilot -f docker-compose.yml -f docker-compose.pilot.yml --profile ai`. Pass `.env.pilot` only for interpolation so each process receives its own database URL.
3. Start only PostgreSQL. Run `bun run db:deploy:postgres` in the backend image with `DATABASE_URL` set to the database owner's connection to `postgres:5432/mawiid`. Use separate logins in the three `PILOT_*_DATABASE_URL` settings. Grant those logins membership in `gateway_role`, `mawiid_agents_role`, and `gate_role` respectively.
4. Start the pilot services. The pilot Caddy configuration uses an internal CA. Install trust on the pilot clients before connecting.

The gateway publishes TCP `8443`. The agents, Purpose Gate, model gateway, and vLLM listen on internal ports `8081`, `8082`, `8080`, and `8000`. LiveKit signaling goes through the TLS gateway. The overlay leaves the existing direct ICE and TURN ports unpublished. Verify a two-client media call on the intended private network. Capture the book's DNS and HTTPS egress checks from the model container.

From the agents container, `GET http://model-gateway:8080/v1/models` should list `qwen2.5-7b-instruct`. Send `GET http://gate:8082/gate/status` with `Authorization: Bearer <gate-token>`. Expect HTTP 200 and `{"data":{"configured":false}}`. An Azimuth question should produce `gate_unconfigured` with no numeric result.

Run `SELECT * FROM public.audit_verify_tenant();` with the gateway login to verify the tenant chain. The PostgreSQL pilot keeps chain rows beyond the 365-day marker until the book defines a chain-preserving retention procedure. Do the rollback rehearsal using two PostgreSQL-compatible images on the same `pgdata` volume.

### Split DGX model gateway

The split deployment runs Qwen2.5 on the DGX and serves it to the MAWIID VM over a loopback-only reverse SSH forward on port `8002`. The DGX run directory is `/workspace/mawiid-qwen25-pilot`. The `mawiid-qwen25-pilot` tmux session supervises vLLM and `mawiid-qwen25-vm-forward` maintains the SSH connection. The restricted forwarding key is dedicated to this model.

On the VM, `mawiid-qwen25-relay` listens on the gateway IP of the internal Docker network `mawiid-qwen25-model` and forwards to VM loopback. `mawiid-qwen25-gateway` exposes the repository's model gateway on port `8080` inside that network. An application container on this network can use `MODEL_GATEWAY_URL=http://mawiid-qwen25-gateway:8080/v1` and `SERVED_MODEL_NAME=qwen2.5-7b-instruct`. Install the model API key from the restricted VM file `/home/mawiid/qwen25-pilot/model-api-key` in the agent process configuration.

The [split services Compose file](docker-compose.pilot-dgx.yml) connects the agents to the existing model network and starts PostgreSQL 16, Redis 7, LiveKit, and the Purpose Gate on a separate internal application network. It has no published host ports.

On the VM, this deployment is installed under `/home/mawiid/book-platform-pilot/state` as Compose project `mawiid-book-pilot`. From that directory, run `docker compose -p mawiid-book-pilot -f compose.yml ps` to see service health. The `migrate` service uses the database owner credential to apply migrations. The agents and the Purpose Gate each use a restricted PostgreSQL login. The gateway login is provisioned for the full application rollout.

Adel requires the released policy files and their signatures in a read-only mount, with the corresponding public key in the agents configuration. The runtime on the DGX requires its own egress check before sovereign pilot sign-off.

### Browser rehearsal

The [rehearsal overlay](docker-compose.pilot-rehearsal.yml) adds the frontend, application backend, and optional CPU speech worker to the split pilot. On the VM, use the base and rehearsal Compose files together with `--profile speech`. It uses tailnet-only HTTPS on `9443` for the app and `9444` for LiveKit signaling. The rehearsal ICE listeners use TCP `17881` and UDP `17882`, bound to the VM's tailnet address. The existing Funnel listeners serve a separate application. The rehearsal network layout still needs a decision for the book's single-port deployment.

The synthetic rehearsal used two isolated Chromium sessions on the VM. Both received audio and video, and the guest rejoined after a reload. One-speaker speech produced visible captions and stored transcript spans. Anis returned a cited answer, Azimuth returned `gate_unconfigured`, and the host confirmed and exported the recap. The tenant audit chain verified after the export.

The first run with overlapping speech exceeded the VM's caption backlog. Measure caption latency and test media from two separate tailnet devices before a live meeting. The DGX model and diagnostic shell shared a network namespace that could reach external DNS and HTTPS, so synthetic input remains the test scope until the model's outbound traffic is restricted. Translated captions and Adel's signed packs are pending.

For a complete handoff guide covering the project architecture, production operations, rollout, rollback limits, and troubleshooting, read [`docs/production-vps-deployment.md`](../../docs/production-vps-deployment.md).

## One command

On a fresh Debian or Ubuntu server, from the repository root:

```sh
make mawiid                                    # or: make mawiid APP_DOMAIN=app.example.com RTC_DOMAIN=rtc.example.com
```

It installs Docker, the Compose plugin, and the NVIDIA Container Toolkit when a GPU driver is present. It creates `.env.production` from `.env.production.example` with generated secrets and renders the LiveKit config. Then it builds the images, migrates the database, and starts the stack. Last, it converts the translation model and starts the AI worker. Without Turso settings the data is kept in SQLite files in the `backend_data` volume. Rerun it after `git pull` to update. `WITH_AI=0` skips the AI worker; `GPU=0` keeps it on the CPU. `make mawiid-status`, `make mawiid-logs` and `make mawiid-down` manage the running stack.

**Azure GPU VM** (Ubuntu 22.04/24.04, e.g. Standard_NV36ads_A10_v5): run `make azure` instead (same options, plus `MT_MODEL=10b|3b` and `REBOOT=1`). Before `make mawiid` it installs the NVIDIA driver the VM size needs (Microsoft's GRID driver on NV-series, which requires Secure Boot off; Ubuntu's signed driver on NC/ND-series), asks for the one reboot that needs, then checks the disk (~80 GB free for 10b: grow the 30 GB default OS disk first) and RAM (~26 GB for the conversion). It then deploys with the GPU and MADLAD 10b, and checks that the AI worker sees the GPU. After a reboot, run `make azure` again; it carries on where it stopped. Open the ports listed at the end in the VM's network security group.

DNS records and the cloud firewall (below) cannot be set from the server: do them first. Email (registration, password reset) needs the `SMTP_*` values in `.env.production`.

The sections below are the same steps done by hand.

## Public endpoints

| Hostname | Role |
| --- | --- |
| `mawiid.laedxdigitalstudio.com` | React frontend and `/api` proxy |
| `rtc.mawiid.laedxdigitalstudio.com` | LiveKit secure WebSocket signaling |

Create an `A` record for each hostname pointing to the VPS public IPv4 address. If these records are managed by Cloudflare, set both to **DNS only** (grey cloud). The normal Cloudflare proxy cannot carry LiveKit's public WebRTC UDP traffic.

Before deployment, open these inbound ports in both the VPS provider firewall and Debian firewall:

| Port | Protocol | Reason |
| --- | --- | --- |
| 80 | TCP | Caddy ACME certificate issuance and HTTP redirect |
| 443 | TCP | HTTPS frontend and secure LiveKit signaling |
| 443 | UDP | Optional HTTP/3 for the frontend |
| 7881 | TCP | WebRTC fallback for networks that block UDP |
| 3478 | UDP | Embedded LiveKit TURN/STUN |
| 50000-60000 | UDP | WebRTC media |

Do not expose port 3000, 6379, or 7880. Docker keeps those services on its private network.

## First deployment

Install Docker Engine, the Docker Compose plugin, Git, and `gettext-base` on the VPS. `envsubst` from `gettext-base` renders the private LiveKit configuration without committing secrets.

```sh
sudo apt update
sudo apt install -y ca-certificates curl git gettext-base
# Install Docker Engine and the Compose plugin using Docker's current Debian instructions.
```

Clone the project, prepare the production environment, and generate independent high-entropy secrets:

```sh
git clone <your-repository-url> mawiid
cd mawiid/infra/compose
cp .env.production.example .env.production
chmod 600 .env.production
nano .env.production
```

Set the Turso, SMTP, and production secrets in `.env.production`. In particular, use separate values for `TURSODB_TOKEN` (main-database auth) and `TURSODB_API_TOKEN` (Turso Platform API, used to provision a new user's vault).

Generate a new LiveKit server secret and JWT secret, for example:

```sh
openssl rand -base64 48
```

Render the secret-bearing LiveKit configuration, run the main-database migrations, then start the stack:

```sh
set -a
. ./.env.production
set +a
sh ./render-livekit-config.sh

docker compose --env-file .env.production -f docker-compose.yml build
docker compose --env-file .env.production -f docker-compose.yml run --rm backend bun src/db/migrate.db.ts
docker compose --env-file .env.production -f docker-compose.yml up -d
```

The migration command is safe to repeat. Do **not** run `make seed` on the VPS: it is only for disposable local test data.

## Verify

```sh
docker compose --env-file .env.production -f docker-compose.yml ps
docker compose --env-file .env.production -f docker-compose.yml logs -f caddy backend livekit
curl -fsS https://mawiid.laedxdigitalstudio.com/api/health
```

After Caddy has issued certificates, create a room and join from two different networks. The join response must give the browser `wss://rtc.mawiid.laedxdigitalstudio.com`, never a `ws://` or private-IP URL.

## Optional AI translation worker

The AI worker is intentionally in the `ai` Compose profile because Whisper and the translation model need substantial CPU, memory, and disk. Start it only after the normal call flow is healthy:

```sh
docker compose --env-file .env.production -f docker-compose.yml --profile ai up -d --build ai
docker compose --env-file .env.production -f docker-compose.yml logs -f ai
```

It opens no public port; it registers with LiveKit over the private Docker network. The first start downloads the Whisper model.

On a host with an NVIDIA GPU (Azure NV36ads A10 v5 or similar: the NVIDIA driver and the NVIDIA Container Toolkit must be installed), add `-f docker-compose.gpu.yml` to every command and set `AI_CUDA=1` in `.env.production`, which puts the CUDA 12 / cuDNN 9 libraries in the image. Without them the worker runs on the CPU.

Translation uses MADLAD-400, converted once into the `ai_models` volume. Set `MAWIID_MT_MODEL=10b` in `.env.production` (`3b` on a CPU host), then convert that size (10b: ~43 GB download into `ai_cache`, ~24 GB of RAM, ~11 GB written to `/models`):

```sh
docker compose --env-file .env.production -f docker-compose.yml --profile ai run --rm ai sh -c \
  "pip install torch --index-url https://download.pytorch.org/whl/cpu && pip install '.[convert]' \
   && python scripts/convert_translation_model.py --model 10b"
docker compose --env-file .env.production -f docker-compose.yml --profile ai restart ai
```

The Darija speech model goes to the same volume the same way (`python scripts/convert_darija_model.py --model turbo`). Hugging Face downloads stay in the `ai_cache` volume; delete `/root/.cache/huggingface` in it afterwards to free the space.

## Updates

```sh
git pull
cd infra/compose
set -a && . ./.env.production && set +a
sh ./render-livekit-config.sh
docker compose --env-file .env.production -f docker-compose.yml build
docker compose --env-file .env.production -f docker-compose.yml run --rm backend bun src/db/migrate.db.ts
docker compose --env-file .env.production -f docker-compose.yml up -d
```

Use `docker compose --env-file .env.production -f docker-compose.yml logs -f <service>` when diagnosing startup issues.
