#!/usr/bin/env bash
# Keeps one outbound SSH connection from the DGX to the VM open, and reconnects when it drops.
#   DGX 127.0.0.1:13000      -> VM bridge :3000  (backend, for transcript saving)
#   VM bridge :9464          -> DGX 127.0.0.1:9464 (worker metrics, for Prometheus on the VM)
#   VM bridge :8001          -> DGX 127.0.0.1:8000 (Qwen for the model gateway; only when
#                               QWEN_PORT is set in env/tunnel.conf)
# Start it inside tmux:  tmux new -d -s caption-tunnel /workspace/mawiid-run/tunnel.sh
set -euo pipefail

here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
. "$here/env/tunnel.conf"
: "${VM_HOST:?set VM_HOST in env/tunnel.conf}" "${VM_BRIDGE_IP:?set VM_BRIDGE_IP in env/tunnel.conf}"
mkdir -p "$here/logs"

# Opt-in: with ExitOnForwardFailure, a port the VM's sshd refuses would take the transcript
# tunnel down too. Set QWEN_PORT=8001 in env/tunnel.conf once the VM allows it.
extra=()
if [ -n "${QWEN_PORT:-}" ]; then
  extra+=(-R "${VM_BRIDGE_IP}:${QWEN_PORT}:127.0.0.1:${QWEN_RUNTIME_PORT:-8000}")
fi

while true; do
  rc=0
  ssh -N \
    -i "$here/env/tunnel_ed25519" \
    -o IdentitiesOnly=yes -o BatchMode=yes -o ExitOnForwardFailure=yes \
    -o ServerAliveInterval=15 -o ServerAliveCountMax=3 \
    -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$here/env/known_hosts" \
    -L "127.0.0.1:13000:${VM_BRIDGE_IP}:3000" \
    -R "${VM_BRIDGE_IP}:9464:127.0.0.1:9464" \
    "${extra[@]}" \
    "mawiid-tunnel@${VM_HOST}" || rc=$?
  echo "$(date -u +%FT%TZ) tunnel exited with code $rc; reconnecting in 5 s" >>"$here/logs/tunnel.log"
  sleep 5
done
