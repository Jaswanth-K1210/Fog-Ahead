"""scripts/local.py as a real process: HTTP in, the fake AWS behind it. Only the forecast is a recording."""
import json
import re
import subprocess
import sys
import urllib.error
import urllib.request

import pytest

import local

DRIVER = """
import sys
sys.path.insert(0, "scripts")
import local
real = local.load_handlers
def load():
    h = real()
    from fog.forecast import FileForecast
    h.forecast_provider = lambda replay: FileForecast("backend/tests/recorded/open-meteo-replay.json", replay=replay)
    return h
local.load_handlers = load
sys.argv = ["local.py", "--port", "0"]
local.main()
"""


@pytest.fixture(scope="module")
def url():
    # a wrong endpoint and profile in the caller's shell must not matter
    env = {**local.os.environ, "AWS_PROFILE": "no-such-profile", "AWS_ENDPOINT_URL_DYNAMODB": "http://127.0.0.1:9"}
    p = subprocess.Popen([sys.executable, "-c", DRIVER], cwd=local.ROOT, env=env, stdout=subprocess.PIPE, text=True)
    try:
        for line in p.stdout:
            if found := re.search(r"on (http://127\.0\.0\.1:\d+) ", line):
                break
        else:
            pytest.fail("scripts/local.py did not start")
        yield found[1]
    finally:
        p.kill()
        p.wait()


def http(url, method="GET", body=None, **headers):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(url, data, {k.replace("_", "-"): v for k, v in headers.items()}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, r.headers, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.headers, e.read()


def test_check_over_http_gives_the_replay_answer(url):
    status, headers, raw = http(url + "/check", "POST", {
        "from": "Greater Noida", "to": "Agra", "mode": "car", "replay_date": "2025-12-30", "window_hours": 5},
        Origin="http://localhost:5173")
    r = json.loads(raw)
    fog = {o["depart"][11:16]: o["fog_km"] for o in r["options"]}
    assert status == 200 and (fog["06:00"], fog["09:00"], fog["10:00"]) == (162.2, 150, 0)
    assert r["best_leave"]["depart"] == "2025-12-30T10:00:00+05:30"
    assert headers["access-control-allow-origin"] == "http://localhost:5173"


def test_commute_over_http(url):
    key = {"X_FogAhead_Key": "k" * 40}
    commute = {"from": "Greater Noida", "to": "Agra", "mode": "car", "leave_time": "07:00", "days": ["mon"], "language": "hi"}
    status, _, raw = http(url + "/commutes", "POST", commute, **key)
    assert status == 201
    assert http(f"{url}/commutes/{json.loads(raw)['id']}", "DELETE", **key)[::2] == (204, b"")
    assert json.loads(http(url + "/commutes", **key)[2]) == {"commutes": []}


def test_explanation_over_http_says_that_bedrock_is_a_fake(url):
    trip = {"from": "Greater Noida", "to": "Agra", "mode": "car", "replay_date": "2025-12-30", "window_hours": 5}
    result = json.loads(http(url + "/check", "POST", trip)[2])
    for o in result["options"]:
        del o["points"]
    status, _, raw = http(url + "/explain", "POST", {"result": result, "language": "hi"})
    answer = json.loads(raw)
    assert status == 200 and answer["source"] == "bedrock" and answer["text"].startswith("[Local fake of Bedrock]")


def test_cors_and_unknown_paths(url):
    status, headers, _ = http(url + "/commutes", "OPTIONS", Origin="http://localhost:8081")
    assert status == 204 and "DELETE" in headers["access-control-allow-methods"]
    assert "access-control-allow-origin" not in http(url + "/health", Origin="http://localhost.evil.example")[1]
    assert http(url + "/nope")[0] == 404
