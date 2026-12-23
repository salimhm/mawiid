# Mawiid: `make help` lists every target. `make mawiid` deploys production on a fresh server;
# the other targets are local development. Local runs use apps/backend/postman/.env.postman (local SQLite, Redis, LiveKit in dev mode).

SHELL := /bin/bash
.DEFAULT_GOAL := help

BACKEND  := apps/backend
FRONTEND := frontend
AI       := services/ai
PYTHON   ?= python3

BACKEND_URL   ?= http://localhost:3000
FRONTEND_PORT ?= 3100
FRONTEND_URL  ?= https://localhost:$(FRONTEND_PORT)
DEV_TLS_DIR   := $(CURDIR)/.secrets/dev-tls

REDIS_CONTAINER   := mawiid-redis
REDIS_IMAGE       := redis:7
LIVEKIT_CONTAINER := mawiid-livekit
LIVEKIT_IMAGE     := livekit/livekit-server
LIVEKIT_CONFIG    ?= infra/livekit.dev.yaml
WAREHOUSE_CONTAINER := mawiid-warehouse
WAREHOUSE_IMAGE     := postgres:17-alpine
WAREHOUSE_PORT      ?= 55432
# 3100 is the frontend, so the gate takes 3110.
GATE_PORT           ?= 3110

# make dev starts scripts/test_report.py in the background: it waits for the servers, runs the tests,
# security probes and load tests, and writes reports/<timestamp>/report.md and .html (reports/latest).
# REPORT=0 turns it off; REPORT_PROFILE=quick|hour|full|none picks the load tests (see the script).
REPORT ?= 1
REPORT_PROFILE ?= quick

# make dev AI_MODELS=0 skips the model conversion on machines without the disk or RAM for it.
AI_MODELS ?= 1
# make dev CAPTIONS=dgx runs the caption worker on a GPU server instead of this machine's CPU
# (the dgx-* targets; the server is set in .env: DGX_SSH, DGX_SSH_PORT, DGX_WORKER_DIR).
CAPTIONS ?= local
# Darija is switched off (services/ai/README.md); convert its model by hand when turning it back on.
AI_MODEL_FILES := $(AI)/data/models/madlad400-3b-mt-ct2/model.bin

.PHONY: agents warehouse gate azimuth-seed mawiid azure mawiid-status mawiid-logs mawiid-down setup seed-if-missing ai-models ai-models-darija certs help install ai-install infra redis livekit infra-down infra-logs seed backend frontend ai dgx-captions dgx-tunnel dgx-worker dgx-sync dgx-stop vm vm-stop vm-logs vm-funnel dev stop users \
        tokens typecheck build test-unit test-ai check smoke test_bot loadtest report test clean

help: ## Show this help
	@awk 'BEGIN {FS = ":.*## "} /^[a-zA-Z_-]+:.*## / {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

# ---------------------------------------------------------------- production

# Installs Docker and the host tools, creates infra/compose/.env.production with generated
# secrets, builds and starts the stack, then the AI worker. Rerun it to update after a git pull.
# Options: make mawiid APP_DOMAIN=app.example.com RTC_DOMAIN=rtc.example.com WITH_AI=0 GPU=auto|1|0
WITH_AI ?= 1
GPU     ?= auto
PROD_COMPOSE = cd infra/compose && $$(docker info >/dev/null 2>&1 || echo sudo) docker compose --env-file .env.production \
	-f docker-compose.yml $$(grep -qs '^AI_CUDA=1' .env.production && echo -f docker-compose.gpu.yml) --profile ai

mawiid: ## Production: install everything on this server and serve the website (rerun to update)
	@APP_DOMAIN="$(APP_DOMAIN)" RTC_DOMAIN="$(RTC_DOMAIN)" AI="$(WITH_AI)" GPU="$(GPU)" bash infra/deploy/mawiid.sh

# Same, on an Azure GPU VM (Ubuntu): also installs the NVIDIA driver the VM size needs (GRID for
# NV-series, reboots once), checks disk and RAM, and runs the AI worker on the GPU with MADLAD 10b.
# Options: make azure APP_DOMAIN=... RTC_DOMAIN=... MT_MODEL=10b|3b REBOOT=1
MT_MODEL ?= 10b
azure: ## Production on an Azure GPU VM: NVIDIA driver, GPU AI worker with MADLAD 10b, whole stack (rerun to update)
	@APP_DOMAIN="$(APP_DOMAIN)" RTC_DOMAIN="$(RTC_DOMAIN)" MT_MODEL="$(MT_MODEL)" REBOOT="$(REBOOT)" bash infra/deploy/azure.sh

mawiid-status: ## Production: show the services
	@$(PROD_COMPOSE) ps

mawiid-logs: ## Production: follow the logs (make mawiid-logs S=backend for one service)
	@$(PROD_COMPOSE) logs -f --tail=100 $(S)

mawiid-down: ## Production: stop the stack (data volumes are kept)
	@$(PROD_COMPOSE) down

# ---------------------------------------------------------------- setup

setup: ## Check the tools and install what make dev needs (safe to repeat)
	@for tool in bun docker openssl curl $(PYTHON); do \
		command -v $$tool >/dev/null || { echo "Missing $$tool: install it first."; exit 1; }; done
	@docker info >/dev/null 2>&1 || { echo "Docker is not running: start it first."; exit 1; }
	@[ -f .env ] || { printf "ENV=dev\nLIVEKIT_URL=ws://localhost:7880\nLIVEKIT_API_KEY=devkey\nLIVEKIT_API_SECRET=secret\n" > .env; \
		echo "Created .env with the local LiveKit settings. Email needs the SMTP_* values from .env.example."; }
	@$(MAKE) --no-print-directory install
	@[ "$(CAPTIONS)" = dgx ] || $(MAKE) --no-print-directory $(AI)/.venv/.installed
	@$(MAKE) --no-print-directory certs

install: ## Install dependencies and generate the Prisma clients
	bun install
	cd $(BACKEND) && bun run db:generate
	cd $(FRONTEND) && bun install

ai-install: ## Create the AI worker's Python environment (Python 3.11+: make ai-install PYTHON=python3.12)
	cd $(AI) && $(PYTHON) -m venv .venv && .venv/bin/pip install -e ".[dev]"
	touch $(AI)/.venv/.installed

$(AI)/.venv/.installed: $(AI)/pyproject.toml
	@$(MAKE) --no-print-directory ai-install

ai-models: ## Convert the translation model if missing (large download, several GB of RAM)
	@if ls $(AI_MODEL_FILES) >/dev/null 2>&1; then echo "AI models are ready"; exit 0; fi; \
		echo "Converting the AI models. This runs once and takes a while; captions start when it finishes."; \
		cd $(AI) && .venv/bin/pip install torch --index-url https://download.pytorch.org/whl/cpu && \
		.venv/bin/pip install -e ".[convert]" && \
		.venv/bin/python scripts/convert_translation_model.py

ai-models-darija: ## Convert the Darija speech model if missing (needed while ar-MA is on)
	@if ls $(AI)/data/models/whisper-darija-ct2/model.bin >/dev/null 2>&1; then echo "Darija model is ready"; exit 0; fi; \
		echo "Converting the Darija model. This runs once and takes a while."; \
		cd $(AI) && .venv/bin/pip install torch --index-url https://download.pytorch.org/whl/cpu && \
		.venv/bin/pip install -e ".[convert]" && \
		.venv/bin/python scripts/convert_darija_model.py --model turbo

# ---------------------------------------------------------------- infrastructure

infra: redis livekit ## Start Redis and LiveKit (Docker) and wait until they answer
	@for i in $$(seq 1 30); do \
		docker exec $(REDIS_CONTAINER) redis-cli ping >/dev/null 2>&1 && curl -sf -o /dev/null http://localhost:7880 && exit 0; \
		sleep 1; done; echo "Redis or LiveKit did not start: see docker logs $(LIVEKIT_CONTAINER)$(if $(TURN_DOMAIN), or $(LIVEKIT_LOG))"; exit 1

redis:
	@docker start $(REDIS_CONTAINER) >/dev/null 2>&1 || \
		docker run -d --name $(REDIS_CONTAINER) -p 6379:6379 $(REDIS_IMAGE) >/dev/null
	@echo "Redis    localhost:6379"

# Host networking so the WebRTC UDP ports are reachable; --dev uses devkey/secret,
# which matches postman/.env.postman. infra/livekit.dev.yaml sends webhooks to the
# backend on :3000 (room_finished closes the room and starts the recap; participants who
# bypass a ban or removal are disconnected). Linux has no host.docker.internal unless
# --add-host maps it to the host, as Docker Desktop does.
# The container is recreated each time so config changes always apply.
# Inside Docker, LiveKit would announce its container address (172.17.x.x) for media,
# which only this machine can reach: other devices on the LAN connect, then drop.
# It announces this machine's LAN address instead (override: make livekit NODE_IP=…).
# Linux: hostname -I. macOS has no hostname -I: the address of the default-route interface
# (a VPN tunnel, utun*, is skipped), else en0 or en1. 127.0.0.1 only if none is found,
# and then other devices cannot get audio or video.
NODE_IP ?= $(shell { hostname -I 2>/dev/null || ipconfig getifaddr "$$(route -n get default 2>/dev/null | awk '/interface:/ && $$2 !~ /^utun/ {print $$2}')" 2>/dev/null || ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null; } | tr ' ' '\n' | grep -m1 -E '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$$' || echo 127.0.0.1)

# Guests outside this network (the app shared through a public link such as Tailscale
# Funnel) cannot reach NODE_IP, so their audio and video never connect. TURN_DOMAIN=<public
# host> turns on LiveKit's TURN relay for them. LiveKit always tells browsers
# turns:<TURN_DOMAIN>:443, with TLS ended in front of it, so the public link must forward
# TLS-terminated TCP on <TURN_DOMAIN>:443 to this machine's port 5349, for example:
#   tailscale funnel --bg --tls-terminated-tcp=443 tcp://127.0.0.1:5349
# (127.0.0.1, not localhost: over IPv6 (::1) the relay refuses with 508.)
# The app itself then needs another public port (Funnel: --https=8443).
# The relay hands a guest's media to the media server at NODE_IP. LiveKit's relay refuses
# private addresses by default (403), so the config allows NODE_IP/32 and nothing else.
# With the relay, LiveKit runs outside Docker (livekit-server, e.g. brew install livekit):
# in a Docker Desktop container the relay's ports are not published and the relay reaches
# NODE_IP only by looping back through Docker's network. Logs: .secrets/livekit.log.
# Outside Docker, LiveKit lists this machine's own addresses (no --node-ip), 127.0.0.1
# included (enable_loopback_candidate). A machine that reaches this one only through an SSH
# tunnel, such as a GPU server running the caption worker, then connects its media over TCP
# with -R 127.0.0.1:7881:127.0.0.1:7881 next to -R 7880 (its own WebRTC library does not
# trust the relay's Let's Encrypt certificate, so the relay is no use to it).
TURN_DOMAIN ?=
LIVEKIT_RUN_CONFIG := $(CURDIR)/.secrets/livekit.yaml
LIVEKIT_PID        := $(CURDIR)/.secrets/livekit.pid
LIVEKIT_LOG        := $(CURDIR)/.secrets/livekit.log

# Stops the LiveKit started outside Docker, if its pid file still names a livekit-server.
# The first signal only drains (LiveKit waits for open meetings to end, keeping its ports),
# so after 3 s it gets a second one, which quits, then SIGKILL if it is still there.
define livekit_native_stop
@pid=$$(cat "$(LIVEKIT_PID)" 2>/dev/null); \
		if [ -n "$$pid" ] && ps -p "$$pid" -o comm= 2>/dev/null | grep -q livekit-server; then \
		for signal in TERM TERM KILL; do kill -s $$signal "$$pid" 2>/dev/null || break; \
		for i in $$(seq 1 15); do kill -0 "$$pid" 2>/dev/null || break 2; sleep 0.2; done; done; fi; \
		rm -f "$(LIVEKIT_PID)"
endef

livekit:
	@mkdir -p "$(dir $(LIVEKIT_RUN_CONFIG))"
	@cp "$(LIVEKIT_CONFIG)" "$(LIVEKIT_RUN_CONFIG)"
	@[ -z "$(TURN_DOMAIN)" ] || printf '\nturn:\n  enabled: true\n  domain: %s\n  tls_port: 5349\n  external_tls: true\n  relay_range_start: 30000\n  relay_range_end: 30200\n  allow_restricted_peer_cidrs:\n    - %s/32\nrtc:\n  enable_loopback_candidate: true\n' "$(TURN_DOMAIN)" "$(NODE_IP)" >> "$(LIVEKIT_RUN_CONFIG)"
	@docker rm -f $(LIVEKIT_CONTAINER) >/dev/null 2>&1 || true
	$(livekit_native_stop)
	@if [ -n "$(TURN_DOMAIN)" ]; then \
		command -v livekit-server >/dev/null || { echo "TURN_DOMAIN runs LiveKit outside Docker: install livekit-server first (brew install livekit)"; exit 1; }; \
		sed -i.bak 's#host\.docker\.internal#localhost#' "$(LIVEKIT_RUN_CONFIG)" && rm -f "$(LIVEKIT_RUN_CONFIG).bak"; \
		mkdir -p "$(dir $(LIVEKIT_LOG))"; \
		nohup livekit-server --config "$(LIVEKIT_RUN_CONFIG)" --dev --bind 0.0.0.0 > "$(LIVEKIT_LOG)" 2>&1 & \
		echo $$! > "$(LIVEKIT_PID)"; \
	else \
		docker run -d --name $(LIVEKIT_CONTAINER) \
			--add-host=host.docker.internal:host-gateway \
			-p 7880:7880/tcp \
			-p 7881:7881/tcp \
			-p 7882:7882/udp \
			-v "$(LIVEKIT_RUN_CONFIG):/etc/livekit.yaml:ro" \
			$(LIVEKIT_IMAGE) \
			--config /etc/livekit.yaml --dev --bind 0.0.0.0 --node-ip $(NODE_IP) >/dev/null; \
	fi
	@echo "LiveKit ws://localhost:7880$(if $(TURN_DOMAIN), (outside Docker; logs $(LIVEKIT_LOG)))"
	@echo "LiveKit TCP RTC $(NODE_IP):7881"
	@echo "LiveKit UDP RTC $(NODE_IP):7882"
	@[ -z "$(TURN_DOMAIN)" ] || echo "LiveKit TURN relay turns:$(TURN_DOMAIN):443 (TLS ended in front, to port 5349)"


infra-down: ## Stop Redis and LiveKit
	-docker stop $(LIVEKIT_CONTAINER) $(REDIS_CONTAINER)
	$(livekit_native_stop)

infra-logs: ## Follow the LiveKit logs
	docker logs -f $(LIVEKIT_CONTAINER)

# ---------------------------------------------------------------- run

seed: ## Reset the local test data (backend must be stopped)
	@if curl -sf $(BACKEND_URL)/health >/dev/null; then \
		echo "The backend is running: stop it first (make stop), the seed replaces its database files."; exit 1; fi
	cd $(BACKEND) && bun run postman:seed

seed-if-missing:
	@[ -f $(BACKEND)/postman/data/main.db ] || $(MAKE) --no-print-directory seed

backend: ## Run the local backend with the public LiveKit configuration
	@set -a; . $(BACKEND)/postman/.env.postman; set +a; \
		postman_jwt_secret="$$JWT_SECRET_KEY"; \
		postman_turso_url="$$TURSODB_URL"; \
		postman_turso_token="$$TURSODB_TOKEN"; \
		postman_turso_db="$$TURSODB_DB"; \
		postman_turso_org="$$TURSODB_ORG"; \
		postman_turso_group_name="$$TURSODB_GROUP_NAME"; \
		postman_turso_group_token="$$TURSODB_GROUP_TOKEN"; \
		postman_redis_url="$$REDIS_URL"; \
		postman_internal_service_token="$$INTERNAL_SERVICE_TOKEN"; \
		postman_translator_agent="$$LIVEKIT_TRANSLATOR_AGENT"; \
		. ./.env; \
		if [ -z "$$LIVEKIT_URL" ] || [ -z "$$LIVEKIT_API_KEY" ] || [ -z "$$LIVEKIT_API_SECRET" ]; then \
			echo "Missing LIVEKIT_URL, LIVEKIT_API_KEY, or LIVEKIT_API_SECRET in .env"; exit 1; \
		fi; \
		cd $(BACKEND) && \
		JWT_SECRET_KEY="$$postman_jwt_secret" \
		TURSODB_URL="$$postman_turso_url" \
		TURSODB_TOKEN="$$postman_turso_token" \
		TURSODB_DB="$$postman_turso_db" \
		TURSODB_ORG="$$postman_turso_org" \
		TURSODB_GROUP_NAME="$$postman_turso_group_name" \
		TURSODB_GROUP_TOKEN="$$postman_turso_group_token" \
		REDIS_URL="$$postman_redis_url" \
		INTERNAL_SERVICE_TOKEN="$$postman_internal_service_token" \
		LIVEKIT_TRANSLATOR_AGENT="$$postman_translator_agent" \
		LIVEKIT_URL="$$LIVEKIT_URL" \
		LIVEKIT_PUBLIC_URL="$${LIVEKIT_PUBLIC_URL:-$$LIVEKIT_URL}" \
		LIVEKIT_API_KEY="$$LIVEKIT_API_KEY" \
		LIVEKIT_API_SECRET="$$LIVEKIT_API_SECRET" \
		PUBLIC_APP_URL="$${PUBLIC_APP_URL:-https://localhost:$(FRONTEND_PORT)}" \
		SMTP_HOST="$$SMTP_HOST" \
		SMTP_PORT="$$SMTP_PORT" \
		SMTP_USER="$$SMTP_USER" \
		SMTP_FROM="$$SMTP_FROM" \
		GOOGLE_APP_PASSWORD="$$GOOGLE_APP_PASSWORD" \
		LOCAL_LLM_BASE_URL="$$LOCAL_LLM_BASE_URL" \
		LOCAL_LLM_BASE_API_KEY="$$LOCAL_LLM_BASE_API_KEY" \
		LOCAL_LLM_MODEL="$$LOCAL_LLM_MODEL" \
		bun run postman:dev

agents: ## Run the agents service (Anis, Adel, Azimuth) on the same database and Redis as `make backend`
	@pkill -f '[b]un run --watch src/agents.ts' && echo "Stopped the agents service already running." && sleep 1 || true
	@shell_llm_url="$$LOCAL_LLM_BASE_URL"; shell_llm_key="$$LOCAL_LLM_BASE_API_KEY"; shell_llm_model="$$LOCAL_LLM_MODEL"; \
		set -a; . $(BACKEND)/postman/.env.postman; set +a; \
		postman_jwt_secret="$$JWT_SECRET_KEY"; \
		postman_turso_url="$$TURSODB_URL"; \
		postman_turso_token="$$TURSODB_TOKEN"; \
		postman_turso_db="$$TURSODB_DB"; \
		postman_turso_org="$$TURSODB_ORG"; \
		postman_turso_group_name="$$TURSODB_GROUP_NAME"; \
		postman_turso_group_token="$$TURSODB_GROUP_TOKEN"; \
		postman_redis_url="$$REDIS_URL"; \
		. ./.env; \
		cd $(BACKEND) && \
		ENV=dev \
		JWT_SECRET_KEY="$$postman_jwt_secret" \
		LOCAL_LLM_BASE_URL="$${shell_llm_url:-$$LOCAL_LLM_BASE_URL}" \
		LOCAL_LLM_BASE_API_KEY="$${shell_llm_key:-$$LOCAL_LLM_BASE_API_KEY}" \
		LOCAL_LLM_MODEL="$${shell_llm_model:-$$LOCAL_LLM_MODEL}" \
		MAWIID_TENANT_ID="$${MAWIID_TENANT_ID:-dev}" \
		ANIS_LANGUAGE="$$ANIS_LANGUAGE" \
		ADEL_PACKS="$$ADEL_PACKS" \
		ADEL_PACKS_DIR="$$ADEL_PACKS_DIR" \
		ADEL_PACK_PUBLIC_KEY="$$ADEL_PACK_PUBLIC_KEY" \
		ADEL_PACK_OVERLAY="$$ADEL_PACK_OVERLAY" \
		MAWIID_GATE_URL="$${MAWIID_GATE_URL:-http://127.0.0.1:$(GATE_PORT)}" \
		GATE_SERVICE_TOKEN="$$GATE_SERVICE_TOKEN" \
		TURSODB_URL="$$postman_turso_url" \
		TURSODB_TOKEN="$$postman_turso_token" \
		TURSODB_DB="$$postman_turso_db" \
		TURSODB_ORG="$$postman_turso_org" \
		TURSODB_GROUP_NAME="$$postman_turso_group_name" \
		TURSODB_GROUP_TOKEN="$$postman_turso_group_token" \
		REDIS_URL="$$postman_redis_url" \
		LIVEKIT_URL="$$LIVEKIT_URL" \
		LIVEKIT_API_KEY="$$LIVEKIT_API_KEY" \
		LIVEKIT_API_SECRET="$$LIVEKIT_API_SECRET" \
		bun run --watch src/agents.ts

# Azimuth in dev: make warehouse (once), make azimuth-seed USER_ID=<id> (once), then make gate and make agents.
# GATE_SERVICE_TOKEN comes from .env; the warehouse credential stays in .env.gate, read only by the gate.
warehouse: ## Start the demo sales warehouse for Azimuth (Postgres in Docker); writes .env.gate on first run
	@if docker ps -a --format '{{.Names}}' | grep -qx '$(WAREHOUSE_CONTAINER)'; then \
		docker start $(WAREHOUSE_CONTAINER) >/dev/null && echo "Demo warehouse running on 127.0.0.1:$(WAREHOUSE_PORT)"; exit 0; \
	fi; \
	if [ -f .env.gate ]; then \
		ro=$$(sed -n 's#^AZIMUTH_WAREHOUSE_URL=postgres://mawiid_gate_ro:\([^@]*\)@127\.0\.0\.1:$(WAREHOUSE_PORT)/.*#\1#p' .env.gate); \
		[ -n "$$ro" ] || { echo ".env.gate does not point at a demo warehouse on 127.0.0.1:$(WAREHOUSE_PORT): move it away to start a new one."; exit 1; }; \
		echo "Creating the demo warehouse with the password from the existing .env.gate (e.g. copied from another machine)"; \
	else \
		ro=$$(openssl rand -hex 16); \
		(umask 077; printf 'AZIMUTH_WAREHOUSE_URL=postgres://mawiid_gate_ro:%s@127.0.0.1:%s/postgres\n' "$$ro" "$(WAREHOUSE_PORT)" > .env.gate); \
	fi; \
	docker run -d --name $(WAREHOUSE_CONTAINER) \
		-e POSTGRES_PASSWORD="$$(openssl rand -hex 16)" -e WAREHOUSE_RO_PASSWORD="$$ro" \
		-v $(CURDIR)/infra/compose/warehouse-demo/init.sql:/docker-entrypoint-initdb.d/init.sql:ro \
		-p 127.0.0.1:$(WAREHOUSE_PORT):5432 $(WAREHOUSE_IMAGE) >/dev/null && \
	echo "Started the demo warehouse on 127.0.0.1:$(WAREHOUSE_PORT) (its read-only login is in .env.gate)"

gate: ## Run the Purpose Gate for Azimuth on 127.0.0.1:3110, same database as `make backend` (make warehouse first)
	@pkill -f '[b]un run --watch src/gate.ts' && echo "Stopped the gate already running." && sleep 1 || true
	@[ -f .env.gate ] || { echo "No .env.gate: run make warehouse first."; exit 1; }
	@set -a; . $(BACKEND)/postman/.env.postman; set +a; \
		postman_turso_url="$$TURSODB_URL"; \
		postman_turso_token="$$TURSODB_TOKEN"; \
		postman_turso_db="$$TURSODB_DB"; \
		postman_turso_org="$$TURSODB_ORG"; \
		postman_turso_group_name="$$TURSODB_GROUP_NAME"; \
		postman_turso_group_token="$$TURSODB_GROUP_TOKEN"; \
		. ./.env; \
		gate_token="$$GATE_SERVICE_TOKEN"; \
		set -a; . ./.env.gate; set +a; \
		if [ $${#gate_token} -lt 32 ]; then echo "Set GATE_SERVICE_TOKEN in .env (openssl rand -hex 32)."; exit 1; fi; \
		cd $(BACKEND) && \
		ENV=dev \
		MAWIID_TENANT_ID="$${MAWIID_TENANT_ID:-dev}" \
		GATE_SERVICE_TOKEN="$$gate_token" \
		GATE_PORT=$(GATE_PORT) \
		TURSODB_URL="$$postman_turso_url" \
		TURSODB_TOKEN="$$postman_turso_token" \
		TURSODB_DB="$$postman_turso_db" \
		TURSODB_ORG="$$postman_turso_org" \
		TURSODB_GROUP_NAME="$$postman_turso_group_name" \
		TURSODB_GROUP_TOKEN="$$postman_turso_group_token" \
		bun run --watch src/gate.ts

azimuth-seed: ## Approve the demo sales view for one user: make azimuth-seed USER_ID=<id> (see make users) [ORG=<id>]
	@[ -n "$(USER_ID)" ] || { echo "Usage: make azimuth-seed USER_ID=<id> [ORG=<id>]   (make users lists the ids)"; exit 1; }
	@cd $(BACKEND) && org="$(ORG)"; \
		if [ -z "$$org" ]; then \
			org=$$(bun -e " \
				const { createClient } = require('@libsql/client'); \
				const db = createClient({ url: 'file:postman/data/main.db' }); \
				let row = (await db.execute('select organization_id from organization where deleted_at is null order by organization_id limit 1')).rows[0]; \
				if (!row) { await db.execute(\"insert into organization (organization_name) values ('Demo company')\"); row = (await db.execute('select max(organization_id) as organization_id from organization')).rows[0]; } \
				console.log(row.organization_id);"); \
		fi; \
		set -a; . ./postman/.env.postman; set +a; \
		ENV=dev MAWIID_TENANT_ID="$${MAWIID_TENANT_ID:-dev}" \
		bun run scripts/azimuth-seed.ts --organization "$$org" --user "$(USER_ID)"

# Same LiveKit server as `make backend`, and the backend's internal token from postman/.env.postman.
# Model settings (MAWIID_STT_*, MAWIID_MT_*) come from .env. The first run downloads Whisper.
ai: ## Run the AI translation worker on its own (make ai-install first)
	@set -a; . ./.env; set +a; \
		if [ -z "$$LIVEKIT_URL" ] || [ -z "$$LIVEKIT_API_KEY" ] || [ -z "$$LIVEKIT_API_SECRET" ]; then \
			echo "Missing LIVEKIT_URL, LIVEKIT_API_KEY, or LIVEKIT_API_SECRET in .env"; exit 1; \
		fi; \
		if [ ! -x $(AI)/.venv/bin/python ]; then echo "Run make ai-install first"; exit 1; fi; \
		livekit_url="$$LIVEKIT_URL"; livekit_key="$$LIVEKIT_API_KEY"; livekit_secret="$$LIVEKIT_API_SECRET"; \
		set -a; . $(BACKEND)/postman/.env.postman; set +a; \
		cd $(AI) && \
		LIVEKIT_URL="$$livekit_url" \
		LIVEKIT_API_KEY="$$livekit_key" \
		LIVEKIT_API_SECRET="$$livekit_secret" \
		MAWIID_LOG_FILE="$${MAWIID_LOG_FILE:-data/logs/worker.log}" \
		bash scripts/run-with-cuda.sh .venv/bin/python -m mawiid_ai.agent dev

# ---------------------------------------------------------------- captions on a GPU server
# make dev CAPTIONS=dgx: the caption worker runs on a GPU server (DGX_SSH in .env) instead of
# this machine's CPU. That server cannot open connections to this machine (a Tailscale node
# shared with you can only be reached), so this machine keeps one SSH connection to it that
# forwards LiveKit signaling (-R 7880), the backend for transcripts (-R 3000), LiveKit media
# over TCP (-R 7881, needs TURN_DOMAIN, see livekit) and the server's LLM for the agents
# (-L 8001). On the server the worker runs in tmux from $DGX_WORKER_DIR/run.sh, which loads
# its settings (LiveKit key and secret, INTERNAL_SERVICE_TOKEN, GPUs) and the code dgx-sync copies.
# DGX_DIRECT=1 in .env: the server reaches this machine on its own (the VM next to it), its
# worker connects straight to this LiveKit and backend, and the tunnel only brings the LLM.
# DGX_SESSION names the worker's tmux session (default caption-worker-mac), one per machine.
DGX_ENV = set -a; . ./.env; set +a; \
	[ -n "$$DGX_SSH" ] && [ -n "$$DGX_WORKER_DIR" ] || { echo "Set DGX_SSH (user@host), DGX_SSH_PORT and DGX_WORKER_DIR in .env"; exit 1; }; \
	dgx_ssh="ssh -o BatchMode=yes -o ConnectTimeout=10 -p $${DGX_SSH_PORT:-22}"; session="$${DGX_SESSION:-caption-worker-mac}"
# Used inside a double-quoted remote command, so $$session and $$DGX_WORKER_DIR come from this machine's .env.
DGX_START = tmux new -d -s $$session 'env -u LD_LIBRARY_PATH -u LD_PRELOAD -u PYTHONHOME $$DGX_WORKER_DIR/run.sh'

dgx-captions: ## Caption worker on the GPU server: copy the code, start it, keep the tunnel open
	@$(MAKE) --no-print-directory dgx-sync
	@$(MAKE) --no-print-directory dgx-tunnel

dgx-sync: ## Copy services/ai code to the GPU server; restart its caption worker if it changed
	@$(DGX_ENV); \
		changed=$$(rsync -ai --delete --exclude __pycache__ -e "$$dgx_ssh" $(AI)/src/ "$$DGX_SSH:$$DGX_WORKER_DIR/services/ai/src/" | grep -c '^[<>ch*]') || true; \
		if [ "$$changed" -gt 0 ]; then \
			$$dgx_ssh "$$DGX_SSH" "tmux kill-session -t $$session 2>/dev/null; $(DGX_START)" && echo "DGX caption worker restarted with the new code"; \
		else \
			$(MAKE) --no-print-directory dgx-worker; \
		fi

dgx-worker: ## Start the caption worker on the GPU server if it is not running
	@$(DGX_ENV); \
		$$dgx_ssh "$$DGX_SSH" "tmux has-session -t $$session 2>/dev/null && echo 'DGX caption worker running' || { $(DGX_START) && echo 'DGX caption worker started'; }"

dgx-stop: ## Stop the caption worker on the GPU server
	@$(DGX_ENV); $$dgx_ssh "$$DGX_SSH" "tmux kill-session -t $$session 2>/dev/null && echo 'DGX caption worker stopped' || echo 'DGX caption worker was not running'"

dgx-tunnel: ## Keep the SSH tunnel to the GPU server open, reopening it if it drops (Ctrl+C closes it)
	@$(DGX_ENV); \
		if [ "$${DGX_DIRECT:-0}" = 1 ]; then fwd="-L 127.0.0.1:8001:127.0.0.1:8001"; what="LLM 8001"; \
		else fwd="-L 127.0.0.1:8001:127.0.0.1:8001 -R 127.0.0.1:7880:127.0.0.1:7880 -R 127.0.0.1:3000:127.0.0.1:3000 -R 127.0.0.1:7881:127.0.0.1:7881"; \
			what="LiveKit 7880 and 7881, backend 3000, LLM 8001"; fi; \
		echo "DGX tunnel to $$DGX_SSH: $$what"; \
		err="$(CURDIR)/.secrets/dgx-tunnel.err"; mkdir -p "$(dir $(LIVEKIT_LOG))"; last=""; \
		while true; do \
			$$dgx_ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3 $$fwd "$$DGX_SSH" 2>"$$err"; \
			reason=$$(grep -m1 -iE 'already in use|cannot listen|refused|timed out|denied|resolve' "$$err" || tail -1 "$$err"); \
			if [ "$$reason" != "$$last" ]; then \
				echo "DGX tunnel closed: $${reason:-connection lost}. Reopening every 10 s (the same error is not repeated)."; \
				case "$$reason" in *"in use"*|*"cannot listen"*) echo "  Another tunnel to $$DGX_SSH holds the port: close it (ps ax | grep 'ssh.*$$DGX_SSH')."; esac; \
			fi; \
			last=$$reason; sleep 10; \
		done

# ---------------------------------------------------------------- the Linux VM
# make vm runs make dev on this Linux VM in a detached tmux session (mawiid), so it keeps
# running after you log out. The public link is Tailscale Funnel on the VM (make vm-funnel,
# once, after sudo tailscale up), and the captions come from the GPU server (CAPTIONS=dgx and
# the DGX_* settings in .env). With .env.gate it also starts Azimuth's demo warehouse and the
# gate (tmux window gate, log .secrets/gate.log). From another machine: ssh <the VM> 'cd mawiid && make vm'.
VM_SESSION := mawiid
VM_LOG     := $(CURDIR)/.secrets/vm.log
VM_DOMAIN   = $$(tailscale status --json 2>/dev/null | python3 -c 'import sys, json; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))' 2>/dev/null)

vm: ## On the Linux VM: run make dev in tmux, public through Tailscale Funnel, captions on the GPU server
	@command -v tmux >/dev/null || { echo "Install tmux first (sudo apt-get install tmux)"; exit 1; }
	@domain=$(VM_DOMAIN); [ -n "$$domain" ] || { echo "Tailscale is not logged in: sudo tailscale up --hostname=mawiid-vm, then make vm-funnel"; exit 1; }; \
		grep -qx "PUBLIC_APP_URL=https://$$domain:8443" .env || echo "Warning: .env needs PUBLIC_APP_URL=https://$$domain:8443, or registration emails are refused"; \
		mkdir -p "$(dir $(VM_LOG))"; tmux kill-session -t $(VM_SESSION) 2>/dev/null; \
		tmux new -d -s $(VM_SESSION) "export PATH=\"$$HOME/.bun/bin:\$$PATH\"; $(MAKE) dev TURN_DOMAIN=$$domain CAPTIONS=dgx REPORT=0 2>&1 | tee $(VM_LOG)"; \
		if [ -f .env.gate ]; then $(MAKE) --no-print-directory warehouse && \
			tmux new-window -d -t $(VM_SESSION) -n gate "export PATH=\"$$HOME/.bun/bin:\$$PATH\"; sleep 20; $(MAKE) gate 2>&1 | tee $(CURDIR)/.secrets/gate.log"; fi; \
		echo "Mawiid is starting on https://$$domain:8443 (make vm-logs to watch, make vm-stop to stop)"

vm-stop: ## On the Linux VM: stop what make vm started (the demo warehouse keeps running)
	@tmux kill-session -t $(VM_SESSION) 2>/dev/null && echo "Stopped the mawiid tmux session" || echo "make vm was not running"
	@pkill -f '[b]un run --watch src/gate.ts' || true
	@$(MAKE) --no-print-directory stop
	$(livekit_native_stop)

vm-logs: ## On the Linux VM: follow the output of make vm (Ctrl+C stops watching, not the servers)
	@tail -n 100 -F "$(VM_LOG)"

vm-funnel: ## On the Linux VM: publish the site on :8443 and the guest relay on :443 through Tailscale Funnel
	@domain=$(VM_DOMAIN); [ -n "$$domain" ] || { echo "Tailscale is not logged in: sudo tailscale up --hostname=mawiid-vm"; exit 1; }; \
		sudo tailscale funnel --bg --https=8443 https+insecure://localhost:$(FRONTEND_PORT) >/dev/null && \
		sudo tailscale funnel --bg --tls-terminated-tcp=443 tcp://127.0.0.1:5349 >/dev/null && \
		tailscale funnel status && echo "Site https://$$domain:8443, guest relay $$domain:443"

# ---------------------------------------------------------------- Grafana
# Grafana and Prometheus in Docker (infra/compose/observability, settings in its .env).
# Prometheus reads the backends /metrics and the caption workers; Grafana shows them.
# Both listen only on this machine: Grafana 127.0.0.1:3001, Prometheus 127.0.0.1:9090.
# They restart with Docker until make grafana-stop; their data is kept in Docker volumes.
OBS_DIR := infra/compose/observability
.PHONY: grafana grafana-stop grafana-logs

# The caption worker on the GPU server (DGX_SSH in .env) serves its numbers only inside that
# server, on 127.0.0.1 at its own port (each worker has one): DGX_METRICS_PORT in .env, else
# MAWIID_METRICS_PORT in the worker's env file in DGX_WORKER_DIR. make grafana keeps an SSH
# tunnel (tmux session mawiid-metrics) that brings them to Docker's bridge on this machine,
# port 9464, which Prometheus reads as gpu-vm.private: GPU_VM_PRIVATE_IP in $(OBS_DIR)/.env
# must be that bridge's address (172.17.0.1 by default). Only this machine can reach it.
OBS_SESSION := mawiid-metrics
OBS_BRIDGE   = $$(ip -4 -o addr show docker0 2>/dev/null | awk '{print $$4}' | cut -d/ -f1)

grafana: ## Start Grafana and Prometheus (Docker) on 127.0.0.1:3001 and :9090
	@[ -f $(OBS_DIR)/.env ] || { echo "Copy $(OBS_DIR)/.env.example to $(OBS_DIR)/.env and set the password first"; exit 1; }
	@cd $(OBS_DIR) && docker compose up -d
	@set -a; . ./.env; set +a; \
		if [ -n "$$DGX_SSH" ] && [ -n "$$DGX_WORKER_DIR" ]; then \
			bridge=$(OBS_BRIDGE); [ -n "$$bridge" ] || { echo "No Docker bridge (docker0): the caption worker's numbers are left out"; exit 0; }; \
			grep -qx "GPU_VM_PRIVATE_IP=$$bridge" $(OBS_DIR)/.env || echo "Warning: set GPU_VM_PRIVATE_IP=$$bridge in $(OBS_DIR)/.env, or Prometheus misses the caption worker"; \
			dgx_ssh="ssh -o BatchMode=yes -o ConnectTimeout=10 -p $${DGX_SSH_PORT:-22}"; \
			port=$${DGX_METRICS_PORT:-$$($$dgx_ssh "$$DGX_SSH" "cat $$DGX_WORKER_DIR/*.env 2>/dev/null | sed -n 's/^MAWIID_METRICS_PORT=//p' | tail -1")}; port=$${port:-9464}; \
			tmux kill-session -t $(OBS_SESSION) 2>/dev/null; \
			tmux new -d -s $(OBS_SESSION) "while true; do $$dgx_ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -L $$bridge:9464:127.0.0.1:$$port $$DGX_SSH; sleep 10; done"; \
			echo "Caption worker numbers: $$DGX_SSH 127.0.0.1:$$port, tunneled to $$bridge:9464"; \
		fi
	@for i in $$(seq 1 60); do curl -fsS http://127.0.0.1:3001/api/health >/dev/null 2>&1 && break; sleep 1; done; \
		curl -fsS http://127.0.0.1:3001/api/health >/dev/null 2>&1 || { echo "Grafana did not answer: make grafana-logs"; exit 1; }
	@echo "Grafana on http://127.0.0.1:3001: user admin, password GRAFANA_ADMIN_PASSWORD in $(OBS_DIR)/.env"
	@echo "From your computer: ssh -N -L 3001:127.0.0.1:3001 <this machine>, then open http://localhost:3001"
	@echo "Prometheus targets: http://127.0.0.1:9090/targets (make grafana-stop to stop both)"

grafana-stop: ## Stop Grafana and Prometheus (their data is kept)
	@tmux kill-session -t $(OBS_SESSION) 2>/dev/null || true
	@cd $(OBS_DIR) && docker compose down

grafana-logs: ## Follow the Grafana and Prometheus logs (Ctrl+C stops watching, not them)
	@cd $(OBS_DIR) && docker compose logs -f --tail=100

certs: ## Create the self-signed development HTTPS certificate if needed
	@sh infra/dev-tls.sh $(DEV_TLS_DIR)

frontend: certs ## Build and run the frontend on https://:3100, or FRONTEND_PORT; http redirects to https
	cd $(FRONTEND) && bun run build && PORT=$(FRONTEND_PORT) TLS_CERT_FILE=$(DEV_TLS_DIR)/cert.pem TLS_KEY_FILE=$(DEV_TLS_DIR)/key.pem BACKEND_URL=$(BACKEND_URL) bun run start

dev: stop setup infra seed-if-missing ## Set up and run everything: Redis, LiveKit, backend, agents, frontend, AI worker (Ctrl+C stops the servers)
	@echo "Mawiid   https://localhost:$(FRONTEND_PORT) and https://$(NODE_IP):$(FRONTEND_PORT)"
	@trap 'kill 0' INT TERM EXIT; \
		$(MAKE) --no-print-directory backend & \
		$(MAKE) --no-print-directory agents & \
		$(MAKE) --no-print-directory frontend & \
		if [ "$(CAPTIONS)" = dgx ]; then $(MAKE) --no-print-directory dgx-captions & \
		else { [ "$(AI_MODELS)" != 1 ] || $(MAKE) --no-print-directory ai-models; MAWIID_STAGE_TIMINGS=$${MAWIID_STAGE_TIMINGS:-$(REPORT)} $(MAKE) --no-print-directory ai; } & fi; \
		{ [ "$(REPORT)" != 1 ] || $(PYTHON) scripts/test_report.py --profile $(REPORT_PROFILE) --quiet; } & \
		wait

# The [x] keeps each pattern from matching this shell's own command line.
stop: ## Stop the backend, agents service, frontend and AI worker
	@pkill -f '[b]un run --env-file=postman/.env.postman --watch src/app.ts' || true
	@pkill -f '[b]un run --watch src/agents.ts' || true
	@pkill -f '[b]un --hot src/index.ts' || true
	@pkill -f '[b]un src/index.ts' || true
	@pkill -f '[m]awiid_ai.agent' || true
	@for i in $$(seq 1 28); do pgrep -f '[b]un .*src/(app|index|agents).ts|[m]awiid_ai.agent' >/dev/null || exit 0; sleep 0.25; done; \
		pkill -9 -f '[b]un .*src/(app|index|agents).ts|[m]awiid_ai.agent' || true

tokens: ## Print login links for the seeded users and the room code
	@cd $(BACKEND) && bun -e " \
		const { createClient } = require('@libsql/client'); \
		const db = createClient({ url: 'file:postman/data/main.db' }); \
		const room = (await db.execute('select room_uid from room_route order by room_route_id limit 1')).rows[0]; \
		console.log('room code:', room ? room.room_uid : '(none, run make seed)'); \
		for (const v of require('./postman/mawiid.postman_environment.json').values) \
			if (v.key.startsWith('token_')) console.log(v.key.slice(6).padEnd(10), '$(FRONTEND_URL)/?token=' + v.value);"

users: ## List the users in the local database
	@cd $(BACKEND) && bun -e " \
		const { createClient } = require('@libsql/client'); \
		const db = createClient({ url: 'file:postman/data/main.db' }); \
		console.table((await db.execute('select user_id, user_phone, user_first_name, user_last_name, user_language, created_at from user where deleted_at is null order by user_id')).rows);"

# ---------------------------------------------------------------- test

typecheck: ## Typecheck backend and frontend
	cd $(BACKEND) && bun x tsc --noEmit
	cd $(FRONTEND) && bun x tsc --noEmit

build: ## Production build of the frontend (frontend/dist)
	cd $(FRONTEND) && bun run build

test-unit: ## Run backend unit tests
	@if find $(BACKEND)/src -name '*.test.ts' | grep -q .; then cd $(BACKEND) && bun test src; \
		else echo "No backend unit tests yet (*.test.ts under $(BACKEND)/src)"; fi

test-ai: ## Run the AI worker's tests (make ai-install first; model tests skip without models)
	cd $(AI) && bash scripts/run-with-cuda.sh .venv/bin/python -m pytest -q

check: typecheck test-unit build ## Static checks, no services needed

smoke: ## End-to-end endpoint checks against the running stack (make dev first)
	cd $(BACKEND) && NODE_TLS_REJECT_UNAUTHORIZED=0 FRONTEND_URL=$(FRONTEND_URL) bun postman/smoke.ts

# Bots speak recorded sentences (FLEURS) in each language and listener bots read the captions;
# each caption is scored against the human reference (WER for speech-to-text, chrF/BLEU for translation).
# Needs LiveKit and the AI worker running (make dev). TEST_BOT_ARGS="--clips 10 --auto-detect" for more.

# OPTIONS
# make test_bot WATCH=1                                  # watch and hear it live at http://localhost:8765
# make test_bot TEST_BOT_ARGS="--clips 10"               # 10 sentences per language
# make test_bot TEST_BOT_ARGS="--auto-detect"            # speakers on "Auto", also tests language detection
# make test_bot TEST_BOT_ARGS="--warmup-s 900"           # wait up to 15 min if the worker is still loading
# make test_bot TEST_BOT_ARGS="--languages fr-FR en-US"  # only some languages
TEST_BOT_ARGS ?=
test_bot: ## Translation test bots: bots speak, listener bots read, captions scored (make dev first)
	@set -a; . ./.env; set +a; \
		livekit_url="$$LIVEKIT_URL"; livekit_key="$$LIVEKIT_API_KEY"; livekit_secret="$$LIVEKIT_API_SECRET"; \
		set -a; . $(BACKEND)/postman/.env.postman; set +a; \
		if [ ! -x $(AI)/.venv/bin/python ]; then echo "Run make ai-install first"; exit 1; fi; \
		cd $(AI) && { [ -f data/translation/parallel.jsonl ] || .venv/bin/python scripts/fetch_samples.py --languages fr-FR en-US ar-SA; } && \
		LIVEKIT_URL="$$livekit_url" LIVEKIT_API_KEY="$$livekit_key" LIVEKIT_API_SECRET="$$livekit_secret" \
		.venv/bin/python scripts/translation_bot.py $(if $(filter 1,$(WATCH)),--watch) $(TEST_BOT_ARGS)

# Load test: LOAD_ROOMS rooms of LOAD_BOTS bots, LOAD_TALKING talking at once per room (0: all),
# for LOAD_MINUTES. Each bot speaks FLEURS clips and times every caption; the resource sampler runs
# alongside (GPU, containers, host). Results: services/ai/data/loadtest/<LOAD_NAME>/.
#   make loadtest                                   # 10 rooms x 10 bots, all talking, 10 min
#   make loadtest LOAD_TALKING=1                    # 10 normal meetings: one person talks at a time
#   make loadtest LOAD_MINUTES=60                   # the 1-hour session
#   make loadtest LOAD_ROOMS=1 LOAD_BOTS=5          # smaller
#   make loadtest LOAD_ARGS="--ramp 1,2,4,6,8,10 --step-minutes 5"   # find the breaking point
LOAD_ROOMS   ?= 10
LOAD_BOTS    ?= 10
LOAD_TALKING ?= 0
LOAD_MINUTES ?= 10
LOAD_NAME    ?= $(LOAD_ROOMS)x$(LOAD_BOTS)-$(shell date +%Y%m%d-%H%M%S)
LOAD_ARGS    ?=
loadtest: ## Load test: 10 rooms x 10 bots talking (LOAD_ROOMS, LOAD_BOTS, LOAD_TALKING, LOAD_MINUTES; make dev first)
	@set -a; . ./.env; set +a; \
		livekit_url="$$LIVEKIT_URL"; livekit_key="$$LIVEKIT_API_KEY"; livekit_secret="$$LIVEKIT_API_SECRET"; \
		set -a; . $(BACKEND)/postman/.env.postman; set +a; \
		if [ ! -x $(AI)/.venv/bin/python ]; then echo "Run make ai-install first"; exit 1; fi; \
		if ! curl -s -o /dev/null --max-time 3 "$$(echo $$livekit_url | sed 's#^ws#http#')"; then \
			echo "LiveKit is not answering at $$livekit_url: start the stack first (make dev)"; exit 1; fi; \
		cd $(AI) && { ls data/samples/ar-SA/*.wav >/dev/null 2>&1 || .venv/bin/python scripts/fetch_samples.py --languages fr-FR en-US ar-SA; } && \
		out=data/loadtest/$(LOAD_NAME); mkdir -p $$out; \
		bash scripts/resource_sampler.sh $$out 5 >/dev/null 2>&1 & sampler=$$!; \
		trap 'kill $$sampler 2>/dev/null' EXIT INT TERM; \
		echo "$(LOAD_ROOMS) rooms x $(LOAD_BOTS) bots, $$( [ "$(LOAD_TALKING)" = 0 ] && echo all || echo $(LOAD_TALKING)) talking per room, $(LOAD_MINUTES) min -> services/ai/$$out"; \
		LIVEKIT_URL="$$livekit_url" LIVEKIT_API_KEY="$$livekit_key" LIVEKIT_API_SECRET="$$livekit_secret" PYTHONUNBUFFERED=1 \
		.venv/bin/python scripts/room_loadtest.py --rooms $(LOAD_ROOMS) --speakers $(LOAD_BOTS) --concurrency $(LOAD_TALKING) \
			--minutes $(LOAD_MINUTES) --out $$out $(LOAD_ARGS)

report: ## Test report against the running stack (make dev first): REPORT_PROFILE=quick|hour|full|none
	@$(PYTHON) scripts/test_report.py --profile $(REPORT_PROFILE)

test: check smoke ## Everything: static checks, then smoke tests

clean: ## Remove the frontend build output
	rm -rf $(FRONTEND)/dist
