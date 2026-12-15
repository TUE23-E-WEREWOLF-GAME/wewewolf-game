"""API 測試：用 Flask test client 走過完整一局。"""
import json
import random

import pytest

import app as appmod


@pytest.fixture()
def client():
    appmod.app.config["TESTING"] = True
    return appmod.app.test_client()


def post(c, path, body):
    return c.post(path, data=json.dumps(body), content_type="application/json")


def test_health_and_index(client):
    r = client.get("/api/health")
    assert r.status_code == 200 and r.get_json() == {"status": "ok"}
    assert r.headers["Cache-Control"] == "no-store"
    r = client.get("/")
    assert r.status_code == 200 and "狼人殺" in r.get_data(as_text=True)
    assert client.get("/api.js").status_code == 200
    assert client.get("/img/wolf.webp").status_code == 200
    assert client.get("/nope").status_code == 404


def test_new_game_returns_state_with_view(client):
    r = post(client, "/api/new", {"names": ["甲", "乙", "丙", "丁"]})
    assert r.status_code == 200
    s = r.get_json()["state"]
    assert s["phase"] == "role-hand" and "view" in s and len(s["players"]) == 4


def test_full_game_over_http(client):
    rng = random.Random(4)
    s = post(client, "/api/new", {"names": ["甲", "乙", "丙", "丁"]}).get_json()["state"]
    for _ in range(600):
        if s["phase"] == "end":
            break
        v, ph = s["view"], s["phase"]
        table = {
            "role-hand": lambda: ("role_show", {}), "role-show": lambda: ("role_done", {}),
            "night-wolf-hand": lambda: ("wolf_enter", {}),
            "night-wolf": lambda: ("wolf_confirm", {"target": rng.choice(v["wolfTargets"])}),
            "night-witch-hand": lambda: ("witch_enter", {}), "night-witch": lambda: ("witch_confirm", {"choice": "none"}),
            "dawn": lambda: ("dawn_next", {}), "vote-hand": lambda: ("vote_enter", {}),
            "vote": lambda: ("vote_cast", {"target": rng.choice(v["voteOptions"] + [0])}),
            "vote-result": lambda: ("result_next", {}),
        }
        if ph == "talk":
            if s["ctx"]["tstage"] == "hand":
                act, args = "talk_compose", {}
            else:
                act, args = "say", {"text": v["talkOptions"][0]}
        else:
            act, args = table[ph]()
        r = post(client, "/api/action", {"state": s, "action": act, "args": args})
        assert r.status_code == 200, r.get_json()
        s = r.get_json()["state"]
    assert s["phase"] == "end" and s["winner"]


def test_view_endpoint_restores_state_after_server_restart(client):
    s = post(client, "/api/new", {"names": ["甲", "乙", "丙", "丁"]}).get_json()["state"]
    s.pop("view")
    r = post(client, "/api/view", {"state": s})
    assert r.status_code == 200 and "view" in r.get_json()["state"]


@pytest.mark.parametrize("path,body", [
    ("/api/new", {"names": ["a"]}),
    ("/api/new", {}),
    ("/api/action", {"state": {}, "action": "role_show"}),
    ("/api/action", {"state": None, "action": "role_show"}),
    ("/api/action", {"action": "hack"}),
    ("/api/view", {"state": "x"}),
])
def test_bad_requests_get_400_json(client, path, body):
    r = post(client, path, body)
    assert r.status_code == 400 and "error" in r.get_json()


def test_non_json_and_wrong_method_and_oversize(client):
    assert client.post("/api/new", data="not json", content_type="text/plain").status_code == 400
    assert client.get("/api/new").status_code in (404, 405)
    assert client.get("/api/new").get_json()["error"]
    assert client.post("/api/new", data="x" * (70 * 1024), content_type="application/json").status_code == 413
    assert client.get("/api/nothing").get_json()["error"]


def test_cors_only_when_configured(client, monkeypatch):
    r = client.get("/api/health", headers={"Origin": "https://example.com"})
    assert "Access-Control-Allow-Origin" not in r.headers
    monkeypatch.setattr(appmod, "_ALLOWED_ORIGINS", {"https://example.com"})
    r = client.get("/api/health", headers={"Origin": "https://example.com"})
    assert r.headers["Access-Control-Allow-Origin"] == "https://example.com"
    r = client.get("/api/health", headers={"Origin": "https://evil.com"})
    assert "Access-Control-Allow-Origin" not in r.headers
