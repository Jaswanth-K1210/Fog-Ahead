"""Forecast providers (Open-Meteo live, Open-Meteo replay, file-based) and 30-minute DynamoDB TTL cache."""
from __future__ import annotations

import http.client
import json
import os
import time
import urllib.parse
import urllib.request
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Callable, Mapping, Protocol, Sequence

import boto3

from .errors import UpstreamError
from .rules import IST, distance_km, known

LIVE_URL = "https://api.open-meteo.com/v1/forecast"
REPLAY_URL = "https://historical-forecast-api.open-meteo.com/v1/forecast"
TIMEOUT_SECONDS = 10.0
CACHE_TTL_SECONDS = 30 * 60
ARCHIVE_TTL_SECONDS = 30 * 24 * 3600  # a day that is a week old no longer changes
FORECAST_DAYS = 3  # today and the next two
MAX_POINTS = 300  # per request: 300 points were answered and 500 got "414 URI too large" (19 December 2026)
DEFAULT_REPLAY_PATH = Path(__file__).resolve().parents[2] / "data" / "replay-2025-12-30.json"

HourlyMap = dict[datetime, dict[str, float | None]]
HttpGet = Callable[[str, float], bytes]


@dataclass(frozen=True)
class ForecastResult:
    hourly: list[HourlyMap]
    source: str
    made_at: str | None
    replay: bool = False


class ForecastProvider(Protocol):
    def forecast(
        self,
        points: Sequence[Mapping[str, Any]],
        *,
        replay_date: date | str | None = None,
    ) -> ForecastResult: ...


class ForecastCache(Protocol):
    def get_many(self, keys: Sequence[str]) -> dict[str, tuple[HourlyMap, str, str | None]]: ...
    def put_many(self, entries: Sequence[tuple[str, HourlyMap, str, str | None]], ttl_seconds: int | None = None) -> None: ...


def default_http_get(url: str, timeout: float) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "FogAhead/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        if getattr(resp, "status", 200) != 200:
            raise UpstreamError(f"Weather service returned status {resp.status}.")
        return resp.read()


def _num(value: Any, lowest: float = float("-inf")) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return known(float(value), lowest)


def _parse_hour(ts: str) -> datetime:
    dt = datetime.fromisoformat(ts)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=IST)
    else:
        dt = dt.astimezone(IST)
    return dt.replace(minute=0, second=0, microsecond=0)


def parse_open_meteo_payload(payload: Any, expected_count: int | None = None) -> list[HourlyMap]:
    """Parse a single-point dict or multi-point list from Open-Meteo into HourlyMaps."""
    if isinstance(payload, dict):
        if payload.get("error"):
            raise UpstreamError(f"Weather service error: {payload.get('reason') or 'unknown'}")
        items = [payload]
    elif isinstance(payload, list):
        items = payload
    else:
        raise UpstreamError("Unexpected response from weather service.")

    if expected_count is not None and len(items) != expected_count:
        raise UpstreamError("Weather service returned a mismatched point count.")

    out: list[HourlyMap] = []
    for item in items:
        if not isinstance(item, dict) or "hourly" not in item:
            raise UpstreamError("Weather service response is missing hourly data.")
        hourly = item["hourly"] or {}
        times = hourly.get("time") or []
        vis_list = hourly.get("visibility") or []
        temp_list = hourly.get("temperature_2m") or []
        wind_list = hourly.get("wind_speed_10m") or []

        point_hours: HourlyMap = {}
        for i, ts in enumerate(times):
            dt = _parse_hour(str(ts))
            vis = _num(vis_list[i], 0.0) if i < len(vis_list) else None
            temp = _num(temp_list[i]) if i < len(temp_list) else None
            wind = _num(wind_list[i], 0.0) if i < len(wind_list) else None
            point_hours[dt] = {"visibility_m": vis, "temp_c": temp, "wind_kmh": wind}
        out.append(point_hours)
    return out


def _encode_hours(hours: HourlyMap) -> str:
    compact = {
        dt.isoformat(): [vals.get("visibility_m"), vals.get("temp_c"), vals.get("wind_kmh")]
        for dt, vals in hours.items()
    }
    return json.dumps(compact, separators=(",", ":"))


def _decode_hours(raw: str) -> HourlyMap:
    data = json.loads(raw)
    return {
        _parse_hour(ts): {"visibility_m": vals[0], "temp_c": vals[1], "wind_kmh": vals[2]}
        for ts, vals in data.items()
    }


class DynamoForecastCache:
    """30-minute per-point forecast cache in DynamoDB with TTL."""

    def __init__(
        self,
        table_name: str | None = None,
        *,
        table: Any = None,
        ttl_seconds: int = CACHE_TTL_SECONDS,
        clock: Callable[[], float] = time.time,
    ):
        if table is not None:
            self.table = table
        else:
            name = table_name or os.environ["TABLE_NAME"]
            self.table = boto3.resource("dynamodb").Table(name)
        self.ttl_seconds = ttl_seconds
        self.clock = clock

    def get_many(self, keys: Sequence[str]) -> dict[str, tuple[HourlyMap, str, str | None]]:
        if not keys:
            return {}
        now = self.clock()
        client = self.table.meta.client
        unique_keys = list(dict.fromkeys(keys))
        hits: dict[str, tuple[HourlyMap, str, str | None]] = {}

        for start in range(0, len(unique_keys), 100):
            chunk = unique_keys[start : start + 100]
            pending = [{"pk": k, "sk": "V1"} for k in chunk]
            while pending:
                resp = client.batch_get_item(RequestItems={self.table.name: {"Keys": pending}})
                for item in resp.get("Responses", {}).get(self.table.name, []):
                    ttl = item.get("ttl")
                    if ttl is not None and float(ttl) > now:
                        hits[str(item["pk"])] = (
                            _decode_hours(str(item["hours"])),
                            str(item["source"]),
                            item.get("made_at"),
                        )
                pending = resp.get("UnprocessedKeys", {}).get(self.table.name, {}).get("Keys", [])
        return hits

    def put_many(self, entries: Sequence[tuple[str, HourlyMap, str, str | None]], ttl_seconds: int | None = None) -> None:
        if not entries:
            return
        ttl = int(self.clock()) + (ttl_seconds or self.ttl_seconds)
        seen: set[str] = set()
        with self.table.batch_writer() as batch:
            for key, hours, source, made_at in entries:
                if key in seen:
                    continue
                seen.add(key)
                item: dict[str, Any] = {
                    "pk": key,
                    "sk": "V1",
                    "source": source,
                    "hours": _encode_hours(hours),
                    "ttl": ttl,
                }
                if made_at is not None:
                    item["made_at"] = made_at
                batch.put_item(Item=item)


class _OpenMeteoBase:
    source: str
    url: str
    replay: bool

    def __init__(
        self,
        *,
        cache: ForecastCache | None = None,
        http_get: HttpGet = default_http_get,
        timeout: float = TIMEOUT_SECONDS,
        clock: Callable[[], float] = time.time,
    ):
        self.cache = cache
        self.http_get = http_get
        self.timeout = timeout
        self.clock = clock

    def _cache_key(self, point: Mapping[str, Any], tag: str) -> str:
        kind = "replay" if self.replay else "live"
        return f"FORECAST#{kind}#{float(point['lat']):.4f},{float(point['lon']):.4f}#{tag}"

    def _query_params(self, points: Sequence[Mapping[str, Any]], replay_date: date | None) -> dict[str, Any]:
        raise NotImplementedError

    def _tag(self, replay_date: date | None) -> str:
        raise NotImplementedError

    def _fetch_batch(self, points: Sequence[Mapping[str, Any]], replay_date: date | None) -> tuple[list[HourlyMap], str]:
        hourly: list[HourlyMap] = []
        try:
            for start in range(0, len(points), MAX_POINTS):
                part = points[start : start + MAX_POINTS]
                query = urllib.parse.urlencode(self._query_params(part, replay_date))
                raw = self.http_get(f"{self.url}?{query}", self.timeout)
                hourly += parse_open_meteo_payload(json.loads(raw), expected_count=len(part))
        # OSError covers URLError and timeouts; ValueError covers bad JSON and bad timestamps
        except (OSError, http.client.HTTPException, ValueError, TypeError, AttributeError) as exc:
            raise UpstreamError("Weather service failed or timed out. Please try again.") from exc
        made_at = datetime.fromtimestamp(self.clock(), IST).replace(microsecond=0).isoformat()
        return hourly, made_at

    def _resolve(self, points: Sequence[Mapping[str, Any]], replay_date: date | None) -> ForecastResult:
        if not points:
            return ForecastResult(hourly=[], source=self.source, made_at=None, replay=self.replay)

        tag = self._tag(replay_date)
        keys = [self._cache_key(p, tag) for p in points]
        cached = self.cache.get_many(keys) if self.cache is not None else {}

        missing_indices = [i for i, k in enumerate(keys) if k not in cached]
        fetched_by_idx: dict[int, tuple[HourlyMap, str, str | None]] = {}
        if missing_indices:
            missing_points = [points[i] for i in missing_indices]
            fetched_hours, made_at = self._fetch_batch(missing_points, replay_date)
            to_store: list[tuple[str, HourlyMap, str, str | None]] = []
            for idx, hours in zip(missing_indices, fetched_hours, strict=True):
                fetched_by_idx[idx] = (hours, self.source, made_at)
                to_store.append((keys[idx], hours, self.source, made_at))
            if self.cache is not None:
                today = datetime.fromtimestamp(self.clock(), IST).date()
                settled = replay_date is not None and replay_date <= today - timedelta(days=7)
                self.cache.put_many(to_store, ttl_seconds=ARCHIVE_TTL_SECONDS if settled else None)

        hourly: list[HourlyMap] = []
        made_ats: list[str] = []
        for i, k in enumerate(keys):
            hours, _src, ts = cached[k] if k in cached else fetched_by_idx[i]
            hourly.append(hours)
            if ts is not None:
                made_ats.append(ts)

        return ForecastResult(
            hourly=hourly,
            source=self.source,
            made_at=min(made_ats) if made_ats else None,
            replay=self.replay,
        )


class OpenMeteoLive(_OpenMeteoBase):
    """ForecastProvider for live Open-Meteo hourly forecasts."""

    source = "Open-Meteo forecast API"
    url = LIVE_URL
    replay = False

    def __init__(self, *, forecast_days: int = FORECAST_DAYS, **kwargs: Any):
        super().__init__(**kwargs)
        self.forecast_days = forecast_days

    def _tag(self, replay_date: date | None) -> str:
        return datetime.fromtimestamp(self.clock(), IST).date().isoformat()

    def _query_params(self, points: Sequence[Mapping[str, Any]], replay_date: date | None) -> dict[str, Any]:
        return {
            "latitude": ",".join(f"{float(p['lat']):.4f}" for p in points),
            "longitude": ",".join(f"{float(p['lon']):.4f}" for p in points),
            "hourly": "visibility,temperature_2m,wind_speed_10m",
            "timezone": "Asia/Kolkata",
            "wind_speed_unit": "kmh",
            "forecast_days": self.forecast_days,
        }

    def forecast(
        self,
        points: Sequence[Mapping[str, Any]],
        *,
        replay_date: date | str | None = None,
    ) -> ForecastResult:
        if replay_date is not None:
            raise ValueError("OpenMeteoLive does not accept replay_date")
        return self._resolve(points, None)


class OpenMeteoReplay(_OpenMeteoBase):
    """ForecastProvider for Open-Meteo historical forecast API."""

    source = "Open-Meteo historical forecast API"
    url = REPLAY_URL
    replay = True

    def __init__(self, *, default_date: date | str | None = None, **kwargs: Any):
        super().__init__(**kwargs)
        self.default_date = default_date

    def _tag(self, replay_date: date | None) -> str:
        assert replay_date is not None
        return replay_date.isoformat()

    def _query_params(self, points: Sequence[Mapping[str, Any]], replay_date: date | None) -> dict[str, Any]:
        assert replay_date is not None
        next_day = replay_date + timedelta(days=1)
        today_ist = datetime.fromtimestamp(self.clock(), IST).date()
        end_date = next_day if next_day <= today_ist else replay_date
        return {
            "latitude": ",".join(f"{float(p['lat']):.4f}" for p in points),
            "longitude": ",".join(f"{float(p['lon']):.4f}" for p in points),
            "start_date": replay_date.isoformat(),
            "end_date": end_date.isoformat(),
            "hourly": "visibility,temperature_2m,wind_speed_10m",
            "timezone": "Asia/Kolkata",
            "wind_speed_unit": "kmh",
        }

    def forecast(
        self,
        points: Sequence[Mapping[str, Any]],
        *,
        replay_date: date | str | None = None,
    ) -> ForecastResult:
        raw = replay_date if replay_date is not None else self.default_date
        if raw is None:
            raise ValueError("replay_date is required for OpenMeteoReplay")
        day = date.fromisoformat(raw) if isinstance(raw, str) else raw
        return self._resolve(points, day)


class FileForecast:
    """ForecastProvider reading recorded JSON files (replay checkpoints or Open-Meteo JSON)."""

    def __init__(self, path: Path | str = DEFAULT_REPLAY_PATH, *, replay: bool | None = None):
        self.path = Path(path)
        self.replay_override = replay

    def forecast(
        self,
        points: Sequence[Mapping[str, Any]],
        *,
        replay_date: date | str | None = None,
    ) -> ForecastResult:
        data = json.loads(self.path.read_text(encoding="utf-8"))

        # Recorded Open-Meteo payload (list or dict with "hourly", or wrapper with "response")
        if isinstance(data, list) or (isinstance(data, dict) and ("hourly" in data or "response" in data)):
            payload = data["response"] if isinstance(data, dict) and "response" in data else data
            parsed = parse_open_meteo_payload(payload)
            source = str(data.get("source", "Recorded Open-Meteo response")) if isinstance(data, dict) else "Recorded Open-Meteo response"
            made_at = data.get("made_at") if isinstance(data, dict) else None
            is_replay = self.replay_override if self.replay_override is not None else bool(
                (isinstance(data, dict) and data.get("replay")) or replay_date is not None
            )
            if len(parsed) == len(points):
                return ForecastResult(hourly=parsed, source=source, made_at=made_at, replay=is_replay)
            raw_items = [payload] if isinstance(payload, dict) else payload
            coords = [(float(it["latitude"]), float(it["longitude"])) for it in raw_items]
            matched = [parsed[min(range(len(coords)), key=lambda i: distance_km((float(p["lat"]), float(p["lon"])), coords[i]))] for p in points]
            return ForecastResult(hourly=matched, source=source, made_at=made_at, replay=is_replay)

        # Checkpoint format (e.g., data/replay-2025-12-30.json)
        day = datetime.fromisoformat(str(data["date"])).replace(tzinfo=IST)
        file_pts = data["points"]
        file_hourly: list[HourlyMap] = []
        for fp in file_pts:
            vis = fp.get("visibility_m") or []
            temp = fp.get("temp_c") or []
            wind = fp.get("wind_kmh") or []
            h_map: HourlyMap = {}
            for h, v in enumerate(vis):
                h_map[day + timedelta(hours=h)] = {
                    "visibility_m": _num(v, 0.0),
                    "temp_c": _num(temp[h]) if h < len(temp) else None,
                    "wind_kmh": _num(wind[h], 0.0) if h < len(wind) else None,
                }
            file_hourly.append(h_map)

        matched = [
            file_hourly[
                min(
                    range(len(file_pts)),
                    key=lambda i: distance_km((float(p["lat"]), float(p["lon"])), (float(file_pts[i]["lat"]), float(file_pts[i]["lon"]))),
                )
            ]
            for p in points
        ]
        source = str(data.get("source", self.path.name))
        made_at = data.get("made_at") or data.get("fetched_at")
        is_replay = self.replay_override if self.replay_override is not None else bool(
            data.get("replay", True) if "date" in data else replay_date is not None
        )
        return ForecastResult(hourly=matched, source=source, made_at=made_at, replay=is_replay)
