import json
import math
from datetime import datetime, timedelta, timezone
from pathlib import Path

import ahead
import pytest
from hypothesis import given, strategies as st

from fog.rules import IST, band, check, distance_km, feels_like, later_minutes, place_points

ROOT = Path(__file__).resolve().parents[2]
DAY = datetime(2025, 12, 30, tzinfo=IST)
NAN = float("nan")


def at(hour, minute=0):
    return DAY + timedelta(hours=hour, minutes=minute)


def hourly(visibility, temp=None, wind=None):
    """One point's forecast: the same temperature and wind all day, visibility by hour."""
    return {at(h): {"visibility_m": v, "temp_c": temp, "wind_kmh": wind} for h, v in enumerate(visibility)}


def trip(*stretches_km, kmh=60):
    points = [{"km": 0, "seconds": 0}]
    for d in stretches_km:
        km = points[-1]["km"] + d
        points.append({"km": km, "seconds": km / kmh * 3600})
    return points


def steady(*visibility):
    """Each point keeps one visibility all day."""
    return [hourly([v] * 24) for v in visibility]


# Fog bands

@pytest.mark.parametrize("metres, name", [
    (0, "very_dense"), (49.9, "very_dense"), (50, "dense"), (199.9, "dense"), (200, "moderate"), (499.9, "moderate"),
    (500, "light"), (999.9, "light"), (1000, "clear"), (24140, "clear"),
])
def test_band_edges(metres, name):
    assert band(metres) == name


@pytest.mark.parametrize("missing", [None, NAN, math.inf, -1])
def test_a_value_that_is_not_a_visibility_is_no_forecast(missing):
    assert band(missing) == "no_forecast"


# Points every 5 km

LINE = [(28.0, 77.0, 0), (28.1, 77.0, 600), (28.1, 77.1, 1800)]


def test_points_every_5_km_and_at_the_end():
    total = round(distance_km(LINE[0], LINE[1]) + distance_km(LINE[1], LINE[2]), 1)
    assert [p["km"] for p in place_points(LINE)] == [0, 5, 10, 15, 20, total]


def test_point_time_and_place_come_from_the_route_not_an_average_speed():
    points, leg = place_points(LINE), distance_km(LINE[0], LINE[1])
    assert points[1]["seconds"] == pytest.approx(600 * 5 / leg)
    assert points[3]["seconds"] == pytest.approx(600 + 1200 * (15 - leg) / distance_km(LINE[1], LINE[2]))
    assert (points[1]["lat"], points[1]["lon"]) == (pytest.approx(28 + 0.1 * 5 / leg), 77.0)
    assert (points[-1]["lat"], points[-1]["lon"], points[-1]["seconds"]) == pytest.approx(LINE[-1])


def test_repeated_route_vertices_are_fine():
    assert place_points([LINE[0], LINE[0], LINE[1], LINE[1], LINE[2]]) == place_points(LINE)


@pytest.mark.parametrize("line", [[], LINE[:1], [LINE[0], LINE[0]], [(28, 77, 0), (29, 77, 50), (30, 77, 40)], [(28, 77, 0), (29, 77, 0)]])
def test_a_line_that_is_not_a_trip_is_refused(line):
    with pytest.raises(ValueError):
        place_points(line)


@given(st.lists(st.tuples(st.floats(8, 35), st.floats(69, 96), st.floats(1, 3600)), min_size=2, max_size=8))
def test_points_properties(steps):
    clock, line = 0, []
    for lat, lon, seconds in steps:
        line.append((lat, lon, clock))
        clock += seconds
    total = sum(distance_km(a, b) for a, b in zip(line, line[1:]))
    if round(total, 1) == 0:
        return
    points = place_points(line)
    kms, times = [p["km"] for p in points], [p["seconds"] for p in points]
    assert kms[0] == 0 and kms[-1] == round(total, 1)
    assert all(b - a == 5 for a, b in zip(kms[:-1], kms[1:-1])) and 0 < kms[-1] - kms[-2] <= 5
    assert times == sorted(times) and times[0] == 0 and times[-1] == pytest.approx(line[-1][2])


# The value for the hour of arrival

def test_each_point_uses_the_hour_the_traveller_arrives():
    by_hour = [1000 + h for h in range(24)]
    r = check(trip(59, 1), [hourly(by_hour)] * 3, "car", at(6))
    assert [p["visibility_m"] for p in r["points"]] == [1006, 1006, 1007]
    assert [p["eta"][11:19] for p in r["points"]] == ["06:00:00", "06:59:00", "07:00:00"]


def test_any_offset_goes_in_and_ist_comes_out():
    forecast = [hourly(range(1000, 1024))] * 2
    assert check(trip(5), forecast, "car", at(6).astimezone(timezone.utc)) == check(trip(5), forecast, "car", at(6))
    assert check(trip(5), forecast, "car", at(6))["depart"] == "2025-12-30T06:00:00+05:30"


def test_a_departure_without_an_offset_is_refused():
    with pytest.raises(ValueError):
        check(trip(5), steady(80, 80), "car", datetime(2025, 12, 30, 6))


def test_a_forecast_that_does_not_match_the_points_is_refused():
    with pytest.raises(ValueError):
        check(trip(5), steady(80), "car", at(6))


# Fog distance

@pytest.mark.parametrize("visibility, fog", [
    ((1000, 1000, 1000), 0), ((199, 1000, 1000), 5), ((1000, 199, 1000), 12), ((1000, 1000, 199), 7),
    ((199, 199, 199), 12), ((200, 200, 200), 0),
])
def test_a_stretch_counts_if_either_end_is_under_200_m(visibility, fog):
    assert check(trip(5, 7), steady(*visibility), "car", at(6))["fog_km"] == fog


def test_missing_forecast_is_unknown_and_never_clear():
    r = check(trip(5, 7, 9), steady(None, 80, 9000, 9000), "car", at(6))
    assert r["points"][0]["band"] == "no_forecast" and r["points"][0]["visibility_m"] is None
    assert (r["fog_km"], r["unknown_km"]) == (12, 5)  # the first stretch is in both


def test_an_hour_outside_the_forecast_is_missing():
    r = check(trip(60), steady(9000, 9000), "car", at(23, 30))
    assert [p["band"] for p in r["points"]] == ["clear", "no_forecast"] and r["unknown_km"] == 60


def test_nan_never_reaches_the_answer():
    r = check(trip(5), [hourly([NAN] * 24, NAN, NAN)] * 2, "two_wheeler", at(6))
    assert "NaN" not in json.dumps(r) and r["unknown_km"] == 5 and r["best_leave"] is None


# Best time to leave

def test_departures_every_30_minutes_for_3_hours():
    r = check(trip(5), steady(80, 80), "car", at(6))
    assert [o["depart"][11:16] for o in r["options"]] == ["06:00", "06:30", "07:00", "07:30", "08:00", "08:30", "09:00"]


def test_earliest_wins_a_tie():
    r = check(trip(5), [hourly([80] * 7 + [9000] * 17)] * 2, "car", at(6))
    assert r["best_leave"] == {"depart": "2025-12-30T07:00:00+05:30", "fog_km": 0, "arrive": "2025-12-30T07:05:00+05:30"}
    assert later_minutes(r) == 60


def test_a_departure_with_missing_forecast_is_never_the_best():
    r = check(trip(5), [hourly([None] * 7 + [80] * 17)] * 2, "car", at(6))
    assert r["best_leave"]["depart"][11:16] == "07:00" and r["best_leave"]["fog_km"] == 5


def test_no_best_time_when_no_departure_has_a_full_forecast():
    r = check(trip(5), steady(None, 9000), "car", at(6))
    assert r["best_leave"] is None and later_minutes(r) is None


# Feels-like cold

def test_feels_like_of_the_plan():
    assert feels_like(7.6, 4.6, 40) == 2.5


@pytest.mark.parametrize("temp, wind, ride, expected", [
    (10.1, 20, 40, 10.1),  # above 10 C
    (8, 0, 4.7, 8),        # too little air movement
    (10, 0, 4.8, 9.8),     # both limits are included
])
def test_wind_chill_limits(temp, wind, ride, expected):
    assert feels_like(temp, wind, ride) == expected


@pytest.mark.parametrize("temp, wind", [(None, 5), (5, None), (NAN, 5), (5, NAN), (5, -1)])
def test_feels_like_is_unknown_without_temperature_or_wind(temp, wind):
    assert feels_like(temp, wind, 40) is None


def test_only_two_wheelers_get_feels_like():
    forecast = [hourly([80] * 24, 7.6, 4.6)] * 2
    ride, drive = (check(trip(10, kmh=40), forecast, mode, at(6)) for mode in ("two_wheeler", "car"))
    assert [p["feels_like_c"] for p in ride["points"]] == [2.5, 2.5]
    assert [p["feels_like_c"] for p in drive["points"]] == [None, None]
    assert [p["temp_c"] for p in drive["points"]] == [7.6, 7.6]


def test_unknown_mode_is_refused():
    with pytest.raises(ValueError):
        check(trip(5), steady(80, 80), "bicycle", at(6))


@given(st.floats(-40, 50), st.floats(0, 150), st.floats(0, 120))
def test_wind_never_makes_it_feel_warmer(temp, wind, ride):
    assert feels_like(temp, wind, ride) <= round(temp, 1)


# Any trip, any forecast

visibilities = st.one_of(st.none(), st.just(NAN), st.sampled_from([0, 49, 50, 199, 200, 999, 1000]), st.floats(0, 30000))


@st.composite
def trips(draw):
    points = trip(*draw(st.lists(st.integers(1, 50), min_size=1, max_size=5)), kmh=draw(st.integers(10, 100)))
    forecast = [hourly(draw(st.lists(visibilities, min_size=24, max_size=24))) for _ in points]
    return points, forecast, draw(st.sampled_from(["car", "two_wheeler"])), at(draw(st.integers(0, 23)), draw(st.integers(0, 59)))


@given(trips())
def test_check_properties(args):
    r = check(*args)
    assert r == check(*args)
    json.dumps(r, allow_nan=False)
    total = r["points"][-1]["km"]
    for o in r["options"]:
        pairs = list(zip(o["points"], o["points"][1:]))
        bad = lambda p: p["band"] in ("very_dense", "dense")
        none = lambda p: p["band"] == "no_forecast"
        assert o["fog_km"] == sum(b["km"] - a["km"] for a, b in pairs if bad(a) or bad(b)) <= total
        assert o["unknown_km"] == sum(b["km"] - a["km"] for a, b in pairs if none(a) or none(b)) <= total
        assert all((p["visibility_m"] is None) == none(p) for p in o["points"])
        assert o["arrive"] == o["points"][-1]["eta"]
    assert {k: r["options"][0][k] for k in r["options"][0]} == {k: r[k] for k in r["options"][0]}
    known = [o for o in r["options"] if o["unknown_km"] == 0]
    if not known:
        assert r["best_leave"] is None
    else:
        best = r["best_leave"]
        assert best["fog_km"] == min(o["fog_km"] for o in known)
        assert best["depart"] == min(o["depart"] for o in known if o["fog_km"] == best["fog_km"])


@given(trips(), st.data())
def test_losing_a_value_never_makes_a_trip_look_better_known(args, data):
    points, forecast, mode, depart = args
    before = check(points, forecast, mode, depart)
    i, h = data.draw(st.integers(0, len(points) - 1)), data.draw(st.integers(0, 23))
    worse = [dict(f) for f in forecast]
    del worse[i][at(h)]
    after = check(points, worse, mode, depart)
    assert all(a["unknown_km"] >= b["unknown_km"] for a, b in zip(after["options"], before["options"]))


# The replay of 30 December 2025

def replay():
    archive = json.loads((ROOT / "data/replay-2025-12-30.json").read_text())["points"]
    points, km = [], 0.0
    for before, p in zip([archive[0], *archive], archive):
        km += distance_km((before["lat"], before["lon"]), (p["lat"], p["lon"]))
        points.append({"km": round(km, 1), "seconds": km / 80 * 3600})
    return check(points, [hourly(p["visibility_m"]) for p in archive], "car", at(6), window_hours=5)


def test_replay_story():
    r = replay()
    by_time = {o["depart"][11:16]: o for o in r["options"]}
    for leave in ("06:00", "09:00"):
        assert [p["band"] for p in by_time[leave]["points"]] == ["dense"] * 5
        assert by_time[leave]["fog_km"] == r["points"][-1]["km"]
    assert not {"dense", "very_dense"} & {p["band"] for p in by_time["10:00"]["points"]}
    assert by_time["10:00"]["fog_km"] == 0
    assert r["best_leave"]["depart"][11:16] == "10:00" and later_minutes(r) == 240


def test_replay_agrees_with_the_prototype():
    """prototype/ahead.py is an independent version of the same rules, on straight lines between the checkpoints."""
    ours = replay()["options"]
    theirs = [m for _, m in ahead.best_leave(6 * 60, 11 * 60)]
    assert len(ours) == len(theirs)
    for option, leave in zip(ours, theirs):
        ride = ahead.ride(leave)
        midnight = datetime(2025, 12, 30, tzinfo=IST)
        for p, (_, km, minute, visibility) in zip(option["points"], ride, strict=True):
            eta = (midnight + timedelta(seconds=int(minute * 60))).isoformat()
            name = ahead.band(visibility).removesuffix(" fog").replace(" ", "_")
            assert (p["eta"], p["visibility_m"], p["band"], round(p["km"])) == (eta, visibility, name, km)
