import http.client
import json
import urllib.error
from urllib.parse import parse_qs, urlsplit
from datetime import datetime, timedelta
from pathlib import Path

import boto3
import pytest
from botocore.stub import Stubber
from moto import mock_aws

from fog.errors import PlaceNotFoundError, RouteNotFoundError, UpstreamError
from fog.forecast import (
    CACHE_TTL_SECONDS,
    DynamoForecastCache,
    FileForecast,
    OpenMeteoLive,
    OpenMeteoReplay,
    TIMEOUT_SECONDS,
)
from fog.routes import AmazonLocationRoutes, SavedRoutes
from fog.rules import IST, check, place_points

ROOT = Path(__file__).resolve().parents[2]


# --- RouteProvider: AmazonLocationRoutes (stub-tested) ---


def _stub_location(region="ap-south-1"):
    routes_client = boto3.client("geo-routes", region_name=region)
    places_client = boto3.client("geo-places", region_name=region)
    return (
        AmazonLocationRoutes(routes_client=routes_client, places_client=places_client),
        Stubber(places_client),
        Stubber(routes_client),
    )


@pytest.mark.parametrize("mode, expected_travel_mode", [("car", "Car"), ("two_wheeler", "Scooter")])
def test_amazon_routes_geocodes_and_uses_car_and_scooter_modes(mode, expected_travel_mode):
    provider, places_stub, routes_stub = _stub_location()
    places_stub.add_response(
        "geocode",
        {"PricingBucket": "Geocoding", "ResultItems": [{"PlaceId": "p", "PlaceType": "Locality", "Title": "Greater Noida", "Position": [77.5227, 28.4359]}]},
        {"QueryText": "Greater Noida", "Filter": {"IncludeCountries": ["IND"]}, "MaxResults": 1},
    )
    places_stub.add_response(
        "geocode",
        {"PricingBucket": "Geocoding", "ResultItems": [{"PlaceId": "p", "PlaceType": "Locality", "Title": "Agra", "Position": [78.0602, 27.2408]}]},
        {"QueryText": "Agra", "Filter": {"IncludeCountries": ["IND"]}, "MaxResults": 1},
    )
    routes_stub.add_response(
        "calculate_routes",
        {
            "LegGeometryFormat": "Simple",
            "Notices": [],
            "PricingBucket": "RoutesHigh",
            "Routes": [
                {
                    "Legs": [
                        {
                            "Type": "Vehicle",
                            "TravelMode": expected_travel_mode,
                            "Geometry": {
                                "LineString": [
                                    [77.5227, 28.4359],
                                    [77.7227, 27.9438],
                                    [78.0602, 27.2408],
                                ]
                            },
                            "VehicleLegDetails": {
                                "Arrival": {"Place": {"Position": [78.0602, 27.2408]}},
                                "Departure": {"Place": {"Position": [77.5227, 28.4359]}},
                                "Incidents": [],
                                "Notices": [],
                                "Spans": [
                                    {"GeometryOffset": 0, "Duration": 2400},
                                    {"GeometryOffset": 1, "Duration": 3600},
                                ],
                                "Summary": {"Overview": {"Distance": 160000, "Duration": 6000}},
                                "TollSystems": [],
                                "Tolls": [],
                                "TravelSteps": [],
                                "AfterTravelSteps": [],
                                "PassThroughWaypoints": [],
                                "TruckRoadTypes": ["None"],
                                "Zones": [],
                            },
                        }
                    ],
                    "MajorRoadLabels": [],
                }
            ],
        },
        {
            "Origin": [77.5227, 28.4359],
            "Destination": [78.0602, 27.2408],
            "TravelMode": expected_travel_mode,
            "LegGeometryFormat": "Simple",
            "SpanAdditionalFeatures": ["Duration", "SpeedLimit"],
        },
    )

    with places_stub, routes_stub:
        route = provider.route("Greater Noida", "Agra", mode)

    assert route.name == "Greater Noida to Agra"
    assert route.source == "Amazon Location Service"
    assert route.approximate is False
    assert route.line[0] == (28.4359, 77.5227, 0.0)
    assert route.line[1] == (27.9438, 77.7227, 2400.0)
    assert route.line[2] == (27.2408, 78.0602, 6000.0)
    pts = place_points(route.line)
    assert pts[0]["km"] == 0 and pts[-1]["seconds"] == pytest.approx(6000.0)


def test_amazon_routes_falls_back_to_overview_duration_and_multi_leg():
    provider, places_stub, routes_stub = _stub_location()
    for name, pos in [("A", [77.0, 28.0]), ("B", [77.2, 28.2])]:
        places_stub.add_response(
            "geocode",
            {"PricingBucket": "Geocoding", "ResultItems": [{"PlaceId": "p", "PlaceType": "Locality", "Title": name, "Position": pos}]},
        )
    routes_stub.add_response(
        "calculate_routes",
        {
            "LegGeometryFormat": "Simple",
            "Notices": [],
            "PricingBucket": "RoutesHigh",
            "Routes": [
                {
                    "Legs": [
                        {
                            "Type": "Vehicle",
                            "TravelMode": "Car",
                            "Geometry": {"LineString": [[77.0, 28.0], [77.1, 28.1]]},
                            "VehicleLegDetails": {
                                "Arrival": {"Place": {"Position": [77.1, 28.1]}},
                                "Departure": {"Place": {"Position": [77.0, 28.0]}},
                                "Incidents": [],
                                "Notices": [],
                                "Spans": [],
                                "Summary": {"Overview": {"Distance": 15000, "Duration": 900}},
                                "TollSystems": [],
                                "Tolls": [],
                                "TravelSteps": [],
                                "AfterTravelSteps": [],
                                "PassThroughWaypoints": [],
                                "TruckRoadTypes": ["None"],
                                "Zones": [],
                            },
                        },
                        {
                            "Type": "Vehicle",
                            "TravelMode": "Car",
                            "Geometry": {"LineString": [[77.1, 28.1], [77.2, 28.2]]},
                            "VehicleLegDetails": {
                                "Arrival": {"Place": {"Position": [77.2, 28.2]}},
                                "Departure": {"Place": {"Position": [77.1, 28.1]}},
                                "Incidents": [],
                                "Notices": [],
                                "Spans": [],
                                "Summary": {"Overview": {"Distance": 15000, "Duration": 1100}},
                                "TollSystems": [],
                                "Tolls": [],
                                "TravelSteps": [],
                                "AfterTravelSteps": [],
                                "PassThroughWaypoints": [],
                                "TruckRoadTypes": ["None"],
                                "Zones": [],
                            },
                        },
                    ],
                    "MajorRoadLabels": [],
                }
            ],
        },
    )

    with places_stub, routes_stub:
        route = provider.route("A", "B", "car")

    assert route.line[0][2] == 0.0
    assert route.line[1][2] == pytest.approx(900.0)
    assert route.line[-1][2] == pytest.approx(2000.0)


def test_amazon_routes_place_not_found():
    provider, places_stub, _ = _stub_location()
    places_stub.add_response("geocode", {"PricingBucket": "Geocoding", "ResultItems": []})
    with places_stub, pytest.raises(PlaceNotFoundError) as exc:
        provider.route("Atlantis", "Agra", "car")
    assert (exc.value.status, exc.value.code) == (404, "place_not_found")


def test_amazon_routes_route_not_found_on_empty_or_validation_error():
    provider, places_stub, routes_stub = _stub_location()
    for _ in range(2):
        places_stub.add_response(
            "geocode",
            {"PricingBucket": "Geocoding", "ResultItems": [{"PlaceId": "p", "PlaceType": "Locality", "Title": "X", "Position": [77.5, 28.4]}]},
        )
    routes_stub.add_response(
        "calculate_routes",
        {"LegGeometryFormat": "Simple", "Notices": [], "PricingBucket": "RoutesHigh", "Routes": []},
    )
    with places_stub, routes_stub, pytest.raises(RouteNotFoundError) as exc:
        provider.route("X", "Y", "car")
    assert (exc.value.status, exc.value.code) == (404, "route_not_found")

    provider2, places_stub2, routes_stub2 = _stub_location()
    for _ in range(2):
        places_stub2.add_response(
            "geocode",
            {"PricingBucket": "Geocoding", "ResultItems": [{"PlaceId": "p", "PlaceType": "Locality", "Title": "X", "Position": [77.5, 28.4]}]},
        )
    routes_stub2.add_client_error("calculate_routes", service_error_code="ValidationException", service_message="No route found")
    with places_stub2, routes_stub2, pytest.raises(RouteNotFoundError):
        provider2.route("X", "Y", "car")


def test_amazon_routes_upstream_errors():
    provider, places_stub, routes_stub = _stub_location()
    places_stub.add_client_error("geocode", service_error_code="ThrottlingException", service_message="slow down")
    with places_stub, pytest.raises(UpstreamError) as exc:
        provider.route("Greater Noida", "Agra", "car")
    assert (exc.value.status, exc.value.code) == (502, "upstream")

    for _ in range(2):
        places_stub.add_response(
            "geocode",
            {"PricingBucket": "Geocoding", "ResultItems": [{"PlaceId": "p", "PlaceType": "Locality", "Title": "X", "Position": [77.5, 28.4]}]},
        )
    routes_stub.add_client_error("calculate_routes", service_error_code="InternalServerException", service_message="boom")
    with places_stub, routes_stub, pytest.raises(UpstreamError):
        provider.route("X", "Y", "car")


def test_amazon_routes_rejects_unknown_mode():
    provider, _, _ = _stub_location()
    with pytest.raises(ValueError):
        provider.route("Greater Noida", "Agra", "bicycle")


# --- RouteProvider: SavedRoutes ---


def test_saved_routes_greater_noida_to_agra_is_present_and_works_for_replay():
    routes = SavedRoutes()
    car_route = routes.route("  greater   noida ", "AGRA", "car")
    assert car_route.name == "Greater Noida to Agra"
    assert car_route.approximate is False
    assert "ODbL" in car_route.source
    assert len(car_route.line) > 50

    pts = place_points(car_route.line)
    assert 155 <= pts[-1]["km"] <= 170

    scooter_route = routes.route("Greater Noida", "Agra", "two_wheeler")
    assert scooter_route.approximate is True

    fc = FileForecast(ROOT / "data" / "replay-2025-12-30.json")
    res = check(pts, fc.forecast(pts).hourly, "car", datetime(2025, 12, 30, 6, 0, tzinfo=IST), window_hours=5)
    by_time = {o["depart"][11:16]: o for o in res["options"]}
    assert by_time["06:00"]["fog_km"] == pts[-1]["km"]
    # on real road timings the trip takes 2 h 12 min, so a 09:00 start meets the fog clearing only near Agra
    assert by_time["09:00"]["fog_km"] == 150
    assert by_time["10:00"]["fog_km"] == 0
    assert res["best_leave"]["depart"][11:16] == "10:00"


def test_saved_routes_place_and_route_not_found(tmp_path):
    (tmp_path / "a-b.json").write_text(json.dumps({
        "from": "Noida", "to": "Agra", "source": "Test", "approximate": True,
        "line": [[28.5, 77.3, 0], [27.2, 78.0, 7200]],
    }))
    (tmp_path / "c-d.json").write_text(json.dumps({
        "from": "Delhi", "to": "Mathura", "source": "Test", "approximate": True,
        "modes": ["car"],
        "line": [[28.6, 77.2, 0], [27.5, 77.7, 5400]],
    }))
    routes = SavedRoutes(tmp_path)
    with pytest.raises(PlaceNotFoundError):
        routes.route("Jaipur", "Agra", "car")
    with pytest.raises(RouteNotFoundError):
        routes.route("Noida", "Mathura", "car")
    with pytest.raises(RouteNotFoundError):
        routes.route("Delhi", "Mathura", "two_wheeler")


# --- ForecastProvider: OpenMeteoLive, OpenMeteoReplay, FileForecast, DynamoForecastCache ---


def _open_meteo_item(lat, lon, start_date="2025-12-30", vis=None, temp=None, wind=None):
    times = [(datetime.fromisoformat(start_date) + timedelta(hours=h)).strftime("%Y-%m-%dT%H:%M") for h in range(24)]
    return {
        "latitude": lat,
        "longitude": lon,
        "hourly": {
            "time": times,
            "visibility": vis if vis is not None else [1000] * 24,
            "temperature_2m": temp if temp is not None else [12.0] * 24,
            "wind_speed_10m": wind if wind is not None else [5.0] * 24,
        },
    }


def test_open_meteo_live_batches_all_points_and_handles_missing_and_single_point():
    calls = []

    def fake_get(url, timeout):
        calls.append((url, timeout))
        if "%2C" not in url.split("latitude=")[1].split("&")[0]:
            return json.dumps(_open_meteo_item(28.4359, 77.5227, "2026-12-18", vis=[None, 80] + [2000] * 22)).encode()
        return json.dumps([
            _open_meteo_item(28.4359, 77.5227, "2026-12-18", vis=[None, 80] + [2000] * 22, temp=[7.6] * 24, wind=[4.6] * 24),
            _open_meteo_item(27.2408, 78.0602, "2026-12-18", vis=[120] * 24, temp=[8.0] * 24, wind=[None] * 24),
        ]).encode()

    now = datetime(2026, 12, 18, 6, 0, tzinfo=IST).timestamp()
    live = OpenMeteoLive(http_get=fake_get, clock=lambda: now)

    res2 = live.forecast([{"lat": 28.4359, "lon": 77.5227}, {"lat": 27.2408, "lon": 78.0602}])
    assert len(calls) == 1
    assert calls[0][1] == TIMEOUT_SECONDS
    assert "timezone=Asia%2FKolkata" in calls[0][0]
    assert "wind_speed_unit=kmh" in calls[0][0]
    assert res2.source == "Open-Meteo forecast API"
    assert res2.made_at == "2026-12-18T06:00:00+05:30"
    assert res2.replay is False
    h0 = datetime(2026, 12, 18, 0, 0, tzinfo=IST)
    assert res2.hourly[0][h0]["visibility_m"] is None
    assert res2.hourly[0][h0 + timedelta(hours=1)]["visibility_m"] == 80
    assert res2.hourly[1][h0]["wind_kmh"] is None

    # Single-point dict response from Open-Meteo also works
    res1 = live.forecast([{"lat": 28.4359, "lon": 77.5227}])
    assert len(res1.hourly) == 1 and res1.hourly[0][h0]["visibility_m"] is None


def test_open_meteo_live_rejects_replay_date_and_maps_failures_to_upstream():
    live = OpenMeteoLive(http_get=lambda u, t: b"{}")
    with pytest.raises(ValueError):
        live.forecast([{"lat": 28.4, "lon": 77.5}], replay_date="2025-12-30")

    for bad_get in [
        lambda u, t: (_ for _ in ()).throw(TimeoutError("timed out")),
        lambda u, t: (_ for _ in ()).throw(urllib.error.URLError("offline")),
        lambda u, t: (_ for _ in ()).throw(http.client.IncompleteRead(b"")),
        lambda u, t: b"not json",
        lambda u, t: json.dumps([{"hourly": {"time": ["soon"]}}] * 2).encode(),
        lambda u, t: json.dumps([{"hourly": [1]}] * 2).encode(),
        lambda u, t: json.dumps({"error": True, "reason": "bad coords"}).encode(),
        lambda u, t: json.dumps([_open_meteo_item(28.4, 77.5)]).encode(),  # wrong point count for 2 pts
    ]:
        p = OpenMeteoLive(http_get=bad_get)
        with pytest.raises(UpstreamError) as exc:
            p.forecast([{"lat": 28.4, "lon": 77.5}, {"lat": 27.2, "lon": 78.0}])
        assert (exc.value.status, exc.value.code) == (502, "upstream")


def test_open_meteo_replay_queries_historical_api():
    seen = []

    def fake_get(url, timeout):
        seen.append((url, timeout))
        return json.dumps([
            _open_meteo_item(28.4359, 77.5227, "2025-12-30", vis=[80] * 10 + [9560] * 14),
            _open_meteo_item(27.2408, 78.0602, "2025-12-30", vis=[80] * 11 + [8760] * 13),
        ]).encode()

    now = datetime(2026, 12, 18, 12, 0, tzinfo=IST).timestamp()
    replay = OpenMeteoReplay(http_get=fake_get, clock=lambda: now)
    res = replay.forecast([{"lat": 28.4359, "lon": 77.5227}, {"lat": 27.2408, "lon": 78.0602}], replay_date="2025-12-30")
    assert len(seen) == 1
    assert seen[0][0].startswith("https://historical-forecast-api.open-meteo.com/v1/forecast?")
    assert "start_date=2025-12-30" in seen[0][0]
    assert "end_date=2025-12-31" in seen[0][0]
    assert res.replay is True
    assert res.source == "Open-Meteo historical forecast API"
    assert res.made_at == "2026-12-18T12:00:00+05:30"

    with pytest.raises(ValueError):
        replay.forecast([{"lat": 28.4359, "lon": 77.5227}])


def test_dynamodb_30_minute_ttl_cache_and_partial_hit():
    with mock_aws():
        ddb = boto3.resource("dynamodb", region_name="ap-south-1")
        table = ddb.create_table(
            TableName="fogahead-test",
            KeySchema=[{"AttributeName": "pk", "KeyType": "HASH"}, {"AttributeName": "sk", "KeyType": "RANGE"}],
            AttributeDefinitions=[{"AttributeName": "pk", "AttributeType": "S"}, {"AttributeName": "sk", "AttributeType": "S"}],
            BillingMode="PAY_PER_REQUEST",
        )
        now = [datetime(2026, 12, 18, 6, 0, tzinfo=IST).timestamp()]
        clock = lambda: now[0]
        fetch_calls = []

        def fake_get(url, timeout):
            fetch_calls.append(url)
            lats = url.split("latitude=")[1].split("&")[0].split("%2C")
            lons = url.split("longitude=")[1].split("&")[0].split("%2C")
            items = [_open_meteo_item(float(la), float(lo), "2026-12-18") for la, lo in zip(lats, lons)]
            return json.dumps(items[0] if len(items) == 1 else items).encode()

        cache = DynamoForecastCache(table=table, clock=clock)
        live = OpenMeteoLive(cache=cache, http_get=fake_get, clock=clock)
        pts = [{"lat": 28.4359, "lon": 77.5227}, {"lat": 28.2250, "lon": 77.5651}]

        # 1. Cold cache: fetches once, stores TTL = now + 1800
        r1 = live.forecast(pts)
        assert len(fetch_calls) == 1
        assert r1.made_at == "2026-12-18T06:00:00+05:30"
        stored = table.get_item(Key={"pk": "FORECAST#live#28.4359,77.5227#2026-12-18", "sk": "V1"})["Item"]
        assert int(stored["ttl"]) == int(now[0]) + CACHE_TTL_SECONDS

        # 2. 29 minutes later: cache hit, 0 HTTP calls
        now[0] += 29 * 60
        r2 = live.forecast(pts)
        assert len(fetch_calls) == 1
        assert r2 == r1

        # 3. Partial hit: add a 3rd point while first 2 are still valid
        r3 = live.forecast([*pts, {"lat": 27.2408, "lon": 78.0602}])
        assert len(fetch_calls) == 2
        assert "27.2408" in fetch_calls[1] and "28.4359" not in fetch_calls[1]
        assert len(r3.hourly) == 3
        assert r3.made_at == "2026-12-18T06:00:00+05:30"  # oldest point's made_at

        # 4. Past 30 minutes from initial fetch: first 2 points expire even before DynamoDB sweeps them
        now[0] += 60
        r4 = live.forecast(pts)
        assert len(fetch_calls) == 3
        assert r4.made_at == "2026-12-18T06:30:00+05:30"


def test_file_forecast_reads_recorded_open_meteo_response(tmp_path):
    rec = tmp_path / "recorded.json"
    rec.write_text(json.dumps({
        "source": "Open-Meteo historical forecast API",
        "made_at": "2026-12-18T10:00:00+05:30",
        "replay": True,
        "response": [
            _open_meteo_item(28.4359, 77.5227, "2025-12-30", vis=[80] * 10 + [9000] * 14),
            _open_meteo_item(27.2408, 78.0602, "2025-12-30", vis=[80] * 11 + [8000] * 13),
        ],
    }))
    ff = FileForecast(rec)
    res = ff.forecast([{"lat": 28.40, "lon": 77.50}, {"lat": 27.90, "lon": 77.70}, {"lat": 27.25, "lon": 78.05}])
    assert res.source == "Open-Meteo historical forecast API"
    assert res.made_at == "2026-12-18T10:00:00+05:30"
    assert res.replay is True
    assert len(res.hourly) == 3
    h10 = datetime(2025, 12, 30, 10, 0, tzinfo=IST)
    assert res.hourly[0][h10]["visibility_m"] == 9000
    assert res.hourly[2][h10]["visibility_m"] == 80


def _recorded(name):
    return json.loads((ROOT / "backend" / "tests" / "recorded" / f"open-meteo-{name}.json").read_text())


def test_recorded_replay_of_30_december_over_the_saved_route():
    body = json.dumps(_recorded("replay")["response"]).encode()
    pts = place_points(SavedRoutes().route("Greater Noida", "Agra", "car").line)
    fc = OpenMeteoReplay(http_get=lambda u, t: body).forecast(pts, replay_date="2025-12-30")
    res = check(pts, fc.hourly, "two_wheeler", datetime(2025, 12, 30, 6, 0, tzinfo=IST), window_hours=5)
    fog = {o["depart"][11:16]: o["fog_km"] for o in res["options"]}
    assert (fog["06:00"], fog["09:00"], fog["10:00"]) == (162.2, 150, 0)
    assert all(o["unknown_km"] == 0 for o in res["options"])
    assert res["best_leave"]["depart"][11:16] == "10:00"
    assert all(p["feels_like_c"] is not None for p in res["points"])


def test_recorded_live_response_has_every_value_for_the_next_day():
    rec = _recorded("live")
    made = datetime.fromisoformat(rec["made_at"])
    body = json.dumps(rec["response"]).encode()
    pts = place_points(SavedRoutes().route("Greater Noida", "Agra", "car").line)
    fc = OpenMeteoLive(http_get=lambda u, t: body, clock=made.timestamp).forecast(pts)
    assert (fc.made_at, fc.replay) == (rec["made_at"], False)
    res = check(pts, fc.hourly, "car", made + timedelta(days=1), window_hours=6)
    assert all(o["unknown_km"] == 0 for o in res["options"])


def test_a_very_long_route_is_split_into_requests_the_weather_service_accepts():
    sizes = []

    def get(url, timeout):
        n = len(parse_qs(urlsplit(url).query)["latitude"][0].split(","))
        sizes.append(n)
        assert len(url) < 8000
        return json.dumps([{"hourly": {"time": ["2026-12-19T00:00"], "visibility": [sum(sizes[:-1]) + i]}} for i in range(n)]).encode()

    points = [{"lat": 10 + i / 100, "lon": 77.0} for i in range(740)]
    got = OpenMeteoLive(http_get=get).forecast(points)
    assert sizes == [300, 300, 140]
    assert [next(iter(h.values()))["visibility_m"] for h in got.hourly] == list(range(740))


def test_an_old_replay_is_kept_for_a_month_and_yesterday_for_30_minutes():
    from fog.forecast import ARCHIVE_TTL_SECONDS
    kept = []

    class Cache:
        def get_many(self, keys):
            return {}

        def put_many(self, entries, ttl_seconds=None):
            kept.append(ttl_seconds)
    hourly = {"hourly": {"time": [], "visibility": []}}
    now = datetime(2026, 12, 19, 12, tzinfo=IST).timestamp()
    provider = OpenMeteoReplay(cache=Cache(), http_get=lambda url, timeout: json.dumps(hourly).encode(), clock=lambda: now)
    for day in ("2025-12-30", "2026-12-18"):
        provider.forecast([{"lat": 28.0, "lon": 77.0}], replay_date=day)
    assert kept == [ARCHIVE_TTL_SECONDS, None]
