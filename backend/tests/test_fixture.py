import json

from make_fixture import OUT, build


def test_fixture_is_exactly_what_the_backend_answers():
    assert json.loads(OUT.read_text(encoding="utf-8")) == build()


def test_fixture_tells_the_replay_story():
    r = build()
    fog = {o["depart"][11:16]: o["fog_km"] for o in r["options"]}
    assert fog["06:00"] == r["route"]["km"] == 162.2 and fog["09:00"] == 150 and fog["10:00"] == 0
    assert r["best_leave"]["depart"][11:16] == "10:00"
