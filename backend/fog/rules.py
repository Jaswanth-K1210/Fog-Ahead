"""The FogAhead rules (plan/fogahead-plan.md, Rules 1 to 6 and 8). Pure functions: the same input gives the same answer."""
import math
from datetime import datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))
FOG_M = 200  # under this a stretch counts as dense fog
BANDS = [(50, "very_dense"), (FOG_M, "dense"), (500, "moderate"), (1000, "light"), (math.inf, "clear")]


def known(value, lowest=-math.inf):
    """The value, or None when it is missing, NaN, infinite or impossibly low. None is shown as "no forecast"."""
    return value if value is not None and math.isfinite(value) and value >= lowest else None


def band(visibility_m):
    v = known(visibility_m, 0)
    return "no_forecast" if v is None else next(name for limit, name in BANDS if v < limit)


def distance_km(a, b):
    """Great-circle distance between two points that start with latitude and longitude."""
    lat1, lon1, lat2, lon2 = map(math.radians, (*a[:2], *b[:2]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(min(1, h)))


def place_points(line, every_km=5):
    """Points every 5 km and at the end. `line` is the route geometry: (lat, lon, travel seconds from the start)."""
    if any(b[2] < a[2] for a, b in zip(line, line[1:])):
        raise ValueError("travel time goes backwards along the route")
    ends = [0.0]
    for a, b in zip(line, line[1:]):
        ends.append(ends[-1] + distance_km(a, b))
    total = round(ends[-1], 1)
    if not total or line[-1][2] <= 0:
        raise ValueError("the route has no length or no travel time")
    points, leg, km = [], 1, 0
    while km < total:
        while ends[leg] < km and leg < len(line) - 1:
            leg += 1
        a, b, length = line[leg - 1], line[leg], ends[leg] - ends[leg - 1]
        # min: rounding `total` up can put the last multiple a few metres past the end
        share = min(1, (km - ends[leg - 1]) / length) if length else 0
        lat, lon, seconds = (x + (y - x) * share for x, y in zip(a, b))
        points.append({"km": km, "lat": lat, "lon": lon, "seconds": seconds})
        km += every_km
    lat, lon, seconds = line[-1]
    return [*points, {"km": total, "lat": lat, "lon": lon, "seconds": seconds}]


def feels_like(temp_c, wind_kmh, ride_kmh):
    """Wind chill while riding. The air temperature itself when the formula does not apply, None when not known."""
    t, wind = known(temp_c), known(wind_kmh, 0)
    if t is None or wind is None:
        return None
    v = wind + ride_kmh
    if t <= 10 and v >= 4.8:
        t = 13.12 + 0.6215 * t - 11.37 * v**0.16 + 0.3965 * t * v**0.16
    return round(t, 1)


def _stretches(points, counts):
    """km of the stretches where either end counts."""
    return round(sum(b["km"] - a["km"] for a, b in zip(points, points[1:])
                     if counts(a["visibility_m"]) or counts(b["visibility_m"])), 1)


def _option(points, forecast, mode, depart):
    # ponytail: average speed of the whole trip, per-stretch speed if the route's own timings prove precise enough
    ride_kmh = points[-1]["km"] / points[-1]["seconds"] * 3600
    out = []
    for p, hours in zip(points, forecast, strict=True):
        eta = (depart + timedelta(seconds=p["seconds"])).replace(microsecond=0)
        now = hours.get(eta.replace(minute=0, second=0), {})
        visibility = known(now.get("visibility_m"), 0)
        temp, wind = known(now.get("temp_c")), known(now.get("wind_kmh"), 0)
        out.append({
            "km": p["km"], "eta": eta.isoformat(), "visibility_m": visibility, "band": band(visibility),
            "temp_c": temp, "wind_kmh": wind,
            "feels_like_c": feels_like(temp, wind, ride_kmh) if mode == "two_wheeler" else None,
        })
    return {
        "depart": depart.isoformat(),
        "fog_km": _stretches(out, lambda v: v is not None and v < FOG_M),
        "unknown_km": _stretches(out, lambda v: v is None),
        "arrive": out[-1]["eta"],
        "points": out,
    }


def check(points, forecast, mode, depart, window_hours=3):
    """The answer of POST /check without `route` and `forecast`.

    points: from place_points. forecast: for each point a dict {start of the hour, as an aware datetime:
    {"visibility_m", "temp_c", "wind_kmh"}}; leave out or set to None what is missing. depart: aware datetime.
    """
    if mode not in ("car", "two_wheeler"):
        raise ValueError(f"unknown mode {mode!r}")
    if depart.tzinfo is None:
        raise ValueError("depart needs an offset")
    start = depart.astimezone(IST).replace(microsecond=0)
    options = [_option(points, forecast, mode, start + timedelta(minutes=m)) for m in range(0, window_hours * 60 + 1, 30)]
    complete = [o for o in options if not o["unknown_km"]]
    best = min(complete, key=lambda o: o["fog_km"], default=None)  # min keeps the earliest on a tie
    return {
        "mode": mode,
        **options[0],
        "best_leave": best and {k: best[k] for k in ("depart", "fog_km", "arrive")},
        "options": options,
    }


def later_minutes(result):
    """The cost of the best leave time: how much later it arrives than leaving at `depart`. None without a best time."""
    if not result["best_leave"]:
        return None
    wait = datetime.fromisoformat(result["best_leave"]["arrive"]) - datetime.fromisoformat(result["arrive"])
    return round(wait.total_seconds() / 60)
