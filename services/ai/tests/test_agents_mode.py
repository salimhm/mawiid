from mawiid_ai.agent.worker import agents_mode


def test_agents_mode_comes_from_the_dispatch_metadata():
    assert agents_mode('{"room_uid": "r1", "agents": true}')
    assert not agents_mode('{"room_uid": "r1"}')  # dispatched for captions only
    assert not agents_mode('{"agents": "true"}')  # only the JSON true the backend sends
    assert not agents_mode("")
    assert not agents_mode(None)
    assert not agents_mode("not json")
    assert not agents_mode("[true]")
