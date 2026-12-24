"""Tells the backend this worker is alive: every 30 seconds, POST /worker/heartbeat with the agent
name it registered under and how many rooms it is captioning.

The backend uses it to log when no caption worker is running, to warn when this worker's
LIVEKIT_TRANSLATOR_AGENT differs from its own (LiveKit would never send it a room), and to fail a
captions request at once instead of waiting for a dispatch nobody takes. Runs in its own thread with
the standard library, so it keeps going whatever the rooms are doing.
"""

from __future__ import annotations

import json
import logging
import os
import socket
import threading
import urllib.error
import urllib.request
from collections.abc import Callable
from typing import Any

log = logging.getLogger(__name__)

INTERVAL_S = 30.0
TIMEOUT_S = 10.0
THREAD_NAME = "backend-heartbeat"

# path, JSON body -> (HTTP status, JSON answer or None). Status 0: the backend could not be reached.
Post = Callable[[str, dict[str, Any]], tuple[int, Any]]


def http_post(base_url: str, token: str) -> Post:
    def post(path: str, body: dict[str, Any]) -> tuple[int, Any]:
        request = urllib.request.Request(
            base_url.rstrip("/") + path,
            data=json.dumps(body).encode(),
            headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=TIMEOUT_S) as response:
                return response.status, json.loads(response.read() or b"null")
        except urllib.error.HTTPError as error:
            return error.code, None
        except (OSError, ValueError):
            return 0, None

    return post


class Heartbeat:
    def __init__(
        self,
        post: Post,
        agent_name: str,
        worker_id: str,
        active_rooms: Callable[[], int],
        interval_s: float = INTERVAL_S,
    ) -> None:
        self._post = post
        self.agent_name = agent_name
        self.worker_id = worker_id
        self._active_rooms = active_rooms
        self._interval = interval_s
        self._stop = threading.Event()
        # Last outcome, so each problem is logged once when it starts, not every 30 seconds.
        self.state = ""

    def beat(self) -> str:
        """Send one heartbeat; returns ok, mismatch, unauthorized or unreachable."""
        try:
            rooms = int(self._active_rooms())
        except Exception:  # the count is informative only
            rooms = 0
        status, answer = self._post(
            "/worker/heartbeat",
            {"agent_name": self.agent_name, "worker_id": self.worker_id, "active_rooms": rooms},
        )
        data = answer.get("data") if isinstance(answer, dict) else None
        if status == 200 and isinstance(data, dict):
            state = "ok" if data.get("matched") else "mismatch"
        elif status == 401:
            state = "unauthorized"
        else:
            state = "unreachable"
        if state != self.state:
            self._report(state, status, data)
        self.state = state
        return state

    def _report(self, state: str, status: int, data: dict[str, Any] | None) -> None:
        if state == "ok":
            log.info("heartbeat: the backend expects agent %r, as registered", self.agent_name)
        elif state == "mismatch":
            log.error(
                "heartbeat: this worker is registered as %r but the backend dispatches %r: "
                "LiveKit will never send it a room. Set the same LIVEKIT_TRANSLATOR_AGENT on both.",
                self.agent_name,
                (data or {}).get("backend_agent_name"),
            )
        elif state == "unauthorized":
            log.error("heartbeat refused: INTERNAL_SERVICE_TOKEN differs from the backend's")
        else:
            log.warning("heartbeat: backend unreachable (HTTP status %s); retrying every %ds", status or "none", self._interval)

    def run(self) -> None:
        while not self._stop.is_set():
            try:
                self.beat()
            except Exception:
                log.exception("heartbeat failed")
            self._stop.wait(self._interval)

    def stop(self) -> None:
        self._stop.set()


def start_heartbeat(agent_name: str, active_rooms: Callable[[], int]) -> Heartbeat | None:
    """Start the heartbeat thread, once per process (dev mode reloads the code in the same process)."""
    url = os.environ.get("MAWIID_BACKEND_URL")
    token = os.environ.get("INTERNAL_SERVICE_TOKEN")
    if not url or not token:
        log.warning("MAWIID_BACKEND_URL or INTERNAL_SERVICE_TOKEN is not set: no heartbeat to the backend")
        return None
    if any(thread.name == THREAD_NAME and thread.is_alive() for thread in threading.enumerate()):
        return None
    heartbeat = Heartbeat(http_post(url, token), agent_name, f"{socket.gethostname()}:{os.getpid()}", active_rooms)
    threading.Thread(target=heartbeat.run, name=THREAD_NAME, daemon=True).start()
    return heartbeat
