import json
import logging
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

from mawiid_ai.agent.heartbeat import Heartbeat, http_post

AGENT = "mawiid-translator"


class FakeBackend:
    def __init__(self, answers) -> None:
        self.answers = list(answers)
        self.bodies: list[dict] = []

    def __call__(self, path: str, body: dict):
        assert path == "/worker/heartbeat"
        self.bodies.append(body)
        return self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]


def matched(value: bool):
    return 200, {"data": {"matched": value, "backend_agent_name": AGENT}}


def test_sends_agent_name_worker_id_and_room_count():
    backend = FakeBackend([matched(True)])
    heartbeat = Heartbeat(backend, AGENT, "host:1", lambda: 3)

    assert heartbeat.beat() == "ok"
    assert backend.bodies == [{"agent_name": AGENT, "worker_id": "host:1", "active_rooms": 3}]


def test_a_name_mismatch_is_logged_once_as_an_error(caplog):
    backend = FakeBackend([(200, {"data": {"matched": False, "backend_agent_name": AGENT}})])
    heartbeat = Heartbeat(backend, "mawiid-translator-typo", "host:1", lambda: 0)

    with caplog.at_level(logging.INFO, logger="mawiid_ai.agent.heartbeat"):
        assert heartbeat.beat() == "mismatch"
        assert heartbeat.beat() == "mismatch"

    errors = [record for record in caplog.records if record.levelno == logging.ERROR]
    assert len(errors) == 1
    assert "mawiid-translator-typo" in errors[0].getMessage() and AGENT in errors[0].getMessage()


def test_states_for_a_wrong_token_and_an_unreachable_backend(caplog):
    backend = FakeBackend([(401, None), (0, None), (502, None), matched(True)])
    heartbeat = Heartbeat(backend, AGENT, "host:1", lambda: 0)

    with caplog.at_level(logging.INFO, logger="mawiid_ai.agent.heartbeat"):
        assert [heartbeat.beat() for _ in range(4)] == ["unauthorized", "unreachable", "unreachable", "ok"]

    # Each change is logged once: refused, unreachable, back to ok.
    assert len(caplog.records) == 3


def test_a_failing_room_count_still_sends_a_heartbeat():
    backend = FakeBackend([matched(True)])

    def broken() -> int:
        raise RuntimeError("no")

    assert Heartbeat(backend, AGENT, "host:1", broken).beat() == "ok"
    assert backend.bodies[0]["active_rooms"] == 0


def test_http_post_talks_to_the_backend():
    seen: dict = {}

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            seen["path"] = self.path
            seen["auth"] = self.headers["Authorization"]
            seen["body"] = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            status = 200 if seen["auth"] == "Bearer secret" else 401
            payload = json.dumps({"data": {"matched": True, "backend_agent_name": AGENT}}).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        base = f"http://127.0.0.1:{server.server_port}/api/"
        status, answer = http_post(base, "secret")("/worker/heartbeat", {"agent_name": AGENT})
        assert status == 200 and answer["data"]["matched"] is True
        assert seen == {"path": "/api/worker/heartbeat", "auth": "Bearer secret", "body": {"agent_name": AGENT}}
        assert http_post(base, "wrong")("/worker/heartbeat", {})[0] == 401
    finally:
        server.shutdown()

    assert http_post(base, "secret")("/worker/heartbeat", {})[0] == 0
