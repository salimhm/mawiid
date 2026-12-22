#!/usr/bin/env bash
# Downloads the pinned Qwen2.5 AWQ build into QWEN_MODEL_DIR and records its hashes (guideline §4.3).
#   /workspace/mawiid-run/qwen-download.sh            download, check, write SHA256SUMS
#   /workspace/mawiid-run/qwen-download.sh --verify   check an offline copy against its SHA256SUMS
# Settings come from env/qwen.conf (copy qwen.conf.example).
set -euo pipefail

here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
. "$here/env/qwen.conf"
: "${QWEN_VENV:?set QWEN_VENV in env/qwen.conf}" "${QWEN_MODEL_DIR:?set QWEN_MODEL_DIR in env/qwen.conf}"

check() {
  local dir=$1
  [ -f "$dir/config.json" ] || { echo "no config.json in $dir" >&2; exit 1; }
  # The build must be 4-bit AWQ (guideline §4.3).
  "$QWEN_VENV/bin/python" -I - "$dir/config.json" <<'PY'
import json, sys
q = json.load(open(sys.argv[1])).get("quantization_config") or {}
method, bits = str(q.get("quant_method", "")).lower(), q.get("bits", q.get("w_bit"))
print(f"quantization: {method} {bits}-bit")
sys.exit(0 if method == "awq" and int(bits or 0) == 4 else 1)
PY
  # Weights only: no pickled .bin files and no Python code from the model repo.
  if find "$dir" -maxdepth 2 \( -name '*.bin' -o -name '*.pt' -o -name '*.pth' -o -name '*.py' -o -name '*.pkl' \) | grep -q .; then
    echo "unexpected .bin/.pt/.py/.pkl files in $dir: refuse this build" >&2
    exit 1
  fi
  ls "$dir"/*.safetensors >/dev/null
  du -sh "$dir"
}

if [ "${1:-}" = "--verify" ]; then
  check "$QWEN_MODEL_DIR"
  (cd "$QWEN_MODEL_DIR" && sha256sum -c --quiet SHA256SUMS)
  echo "verified: $QWEN_MODEL_DIR"
  exit 0
fi

: "${QWEN_REPO:?set QWEN_REPO}" "${QWEN_REVISION:?set QWEN_REVISION}"
[ "$QWEN_REPO" != REPLACE_ME ] && [ "$QWEN_REVISION" != REPLACE_ME ] || { echo "pin QWEN_REPO and QWEN_REVISION first" >&2; exit 1; }

export HF_HOME=${HF_HOME:-/workspace/hf}
hf=$QWEN_VENV/bin/hf
[ -x "$hf" ] || hf=$QWEN_VENV/bin/huggingface-cli
"$hf" download "$QWEN_REPO" --revision "$QWEN_REVISION" --local-dir "$QWEN_MODEL_DIR"

check "$QWEN_MODEL_DIR"
(cd "$QWEN_MODEL_DIR" && sha256sum ./*.safetensors ./*.json > SHA256SUMS)
echo "downloaded $QWEN_REPO@$QWEN_REVISION to $QWEN_MODEL_DIR; hashes in SHA256SUMS"
