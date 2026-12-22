#!/usr/bin/env bash
# Smoke tests for the authenticated Qwen2.5 DGX process.
#   On the DGX:  /workspace/mawiid-run/qwen-smoke.sh
#   On the VM:   QWEN_API_KEY=<key> ./qwen-smoke.sh http://172.17.0.1:8001/v1
# On the DGX it also checks the log (no prompt body, KV cache size).
set -uo pipefail

here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
[ -f "$here/env/qwen.conf" ] && . "$here/env/qwen.conf"
base=${1:-http://127.0.0.1:${QWEN_PORT:-8000}/v1}
model=${QWEN_SERVED_NAME:-qwen2.5-7b-instruct}
key=${QWEN_API_KEY:?set QWEN_API_KEY or env/qwen.conf}
local_run=$([ -f "$here/logs/qwen.log" ] && [ -z "${1:-}" ] && echo 1 || echo 0)
marker="Marker-$RANDOM$RANDOM"
failed=0

pass() { printf 'PASS  %s\n' "$1"; }
fail() { printf 'FAIL  %s\n' "$1"; failed=1; }

# 1. The served name is listed, and the key is required.
models=$(curl -fsS -m 10 "$base/models" -H "Authorization: Bearer $key" 2>&1)
grep -q "\"$model\"" <<<"$models" && pass "/v1/models lists $model" || fail "/v1/models: $models"
code=$(curl -s -o /dev/null -w '%{http_code}' -m 10 "$base/models")
[ "$code" = 401 ] && pass "no key: 401" || fail "no key answered $code, expected 401"

# 2. A chat answer forced to a JSON schema, and its latency.
body=$(cat <<JSON
{"model":"$model","max_tokens":120,"temperature":0,
 "messages":[{"role":"user","content":"$marker. Give one action item: Sara sends the budget on Friday."}],
 "response_format":{"type":"json_schema","json_schema":{"name":"item","schema":{
   "type":"object","properties":{"text":{"type":"string"},"proposed_owner":{"type":"string"}},
   "required":["text","proposed_owner"]}}}}
JSON
)
start=$(date +%s%N)
answer=$(curl -fsS -m 60 "$base/chat/completions" -H "Authorization: Bearer $key" -H 'Content-Type: application/json' -d "$body" 2>&1)
ms=$(( ($(date +%s%N) - start) / 1000000 ))
content=$(python3 -I -c 'import json,sys; print(json.load(sys.stdin)["choices"][0]["message"]["content"])' <<<"$answer" 2>/dev/null)
if python3 -I -c 'import json,sys; d=json.loads(sys.stdin.read()); assert d["text"] and d["proposed_owner"]' <<<"$content" 2>/dev/null; then
  pass "JSON schema answer in ${ms} ms: $content"
else
  fail "JSON schema answer: ${content:-$answer}"
fi

# 3. A tool call comes back as OpenAI tool_calls (hermes parser).
tool_body=$(cat <<JSON
{"model":"$model","max_tokens":120,"temperature":0,
 "messages":[{"role":"user","content":"How many minutes are left in this meeting?"}],
 "tools":[{"type":"function","function":{"name":"meeting_get_clock","description":"Elapsed and remaining minutes of the meeting","parameters":{"type":"object","properties":{}}}}],
 "tool_choice":"auto"}
JSON
)
tool_answer=$(curl -fsS -m 60 "$base/chat/completions" -H "Authorization: Bearer $key" -H 'Content-Type: application/json' -d "$tool_body" 2>&1)
grep -q '"meeting_get_clock"' <<<"$tool_answer" && grep -q '"tool_calls"' <<<"$tool_answer" \
  && pass "tool call parsed (meeting_get_clock)" || fail "tool call: $tool_answer"

if [ "$local_run" = 1 ]; then
  # 4. No prompt body in the log (red line 11, sign-off check 9).
  hits=$(grep -c "$marker" "$here/logs/qwen.log")
  [ "$hits" = 0 ] && pass "prompt marker absent from logs/qwen.log" || fail "prompt marker found $hits times in logs/qwen.log"

  # 5. Verify the KV cache fits the configured context.
  kv=$(grep -oE 'GPU KV cache size: [0-9,]+ tokens' "$here/logs/qwen.log" | tail -1 | grep -oE '[0-9,]+' | tr -d ,)
  if [ -n "$kv" ] && [ "$kv" -ge "${QWEN_MAX_MODEL_LEN:-8192}" ]; then
    pass "KV cache $kv tokens"
  else
    fail "KV cache ${kv:-unknown} tokens: add --enforce-eager (QWEN_EXTRA_ARGS)"
  fi

fi

echo
[ "$failed" = 0 ] && echo "all smoke tests passed" || echo "some smoke tests failed"
echo "Last check by hand: a test room still gets Darija captions from the pilot Whisper worker."
exit "$failed"
