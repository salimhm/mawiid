#!/usr/bin/env bash
# Runs Qwen2.5-7B-Instruct-AWQ on the allocated DGX GPU and restarts it
# whenever it exits. Use the allocated GPU after recording the deployment boundary:
#   tmux new -d -s qwen /workspace/mawiid-run/run-qwen.sh
# Settings come from env/qwen.conf (copy qwen.conf.example, chmod 600).
set -euo pipefail

here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
conf=$here/env/qwen.conf
. "$conf"
: "${QWEN_VENV:?set QWEN_VENV in env/qwen.conf}" "${QWEN_MODEL_DIR:?set QWEN_MODEL_DIR in env/qwen.conf}"
: "${QWEN_API_KEY:?set QWEN_API_KEY in env/qwen.conf}"
[ "$QWEN_API_KEY" != REPLACE_ME ] || { echo "set QWEN_API_KEY (openssl rand -hex 32)" >&2; exit 1; }
[ "$(stat -c %a "$conf")" = 600 ] || { echo "env/qwen.conf holds the API key: chmod 600 it first" >&2; exit 1; }
[ -f "$QWEN_MODEL_DIR/config.json" ] || { echo "no model in $QWEN_MODEL_DIR: run qwen-download.sh first" >&2; exit 1; }
mkdir -p "$here/logs"

if pgrep -f "vllm serve $QWEN_MODEL_DIR" >/dev/null; then
  echo "the Qwen server is already running" >&2
  exit 1
fi

export CUDA_DEVICE_ORDER=PCI_BUS_ID
export CUDA_VISIBLE_DEVICES=${QWEN_GPU:?set the allocated GPU in env/qwen.conf}
# Weights are on disk before the meeting: the server never downloads (guideline §4.5).
export HF_HUB_OFFLINE=1

# Request logging stays off (red line 11). vLLM versions that log requests by default take
# --disable-log-requests; newer ones only log with --enable-log-requests, which is never set.
log_flag=()
if "$QWEN_VENV/bin/vllm" serve --help=all 2>/dev/null | grep -- '--disable-log-requests' >/dev/null; then
  log_flag=(--disable-log-requests)
fi

while true; do
  echo "$(date -u +%FT%TZ) start vllm on GPU $CUDA_VISIBLE_DEVICES util=$QWEN_GPU_MEMORY_UTILIZATION len=$QWEN_MAX_MODEL_LEN seqs=$QWEN_MAX_NUM_SEQS" >>"$here/logs/qwen-supervisor.log"
  rc=0
  # No --trust-remote-code: Qwen2.5 is built into vLLM.
  "$QWEN_VENV/bin/vllm" serve "$QWEN_MODEL_DIR" \
    --served-model-name "${QWEN_SERVED_NAME:-qwen2.5-7b-instruct}" \
    --host 127.0.0.1 --port "${QWEN_PORT:-8000}" \
    --api-key "$QWEN_API_KEY" \
    --gpu-memory-utilization "${QWEN_GPU_MEMORY_UTILIZATION:-0.70}" \
    --max-model-len "${QWEN_MAX_MODEL_LEN:-8192}" \
    --max-num-seqs "${QWEN_MAX_NUM_SEQS:-4}" \
    --enable-prefix-caching \
    --enable-auto-tool-choice --tool-call-parser hermes \
    ${QWEN_EXTRA_ARGS:-} "${log_flag[@]}" \
    >>"$here/logs/qwen.log" 2>&1 || rc=$?
  echo "$(date -u +%FT%TZ) vllm exited with code $rc; restarting in 10 s" >>"$here/logs/qwen-supervisor.log"
  sleep 10
done
