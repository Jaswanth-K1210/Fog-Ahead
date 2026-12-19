"""Route providers: Amazon Location Routes V2 (stub-tested) and local saved routes."""
from __future__ import annotations

import json
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from .errors import PlaceNotFoundError, RouteNotFoundError, UpstreamError
from .rules import distance_km

DEFAULT_ROUTES_DIR = Path(__file__).resolve().parents[2] / "data" / "routes"
# the API function has 25 s in all; the botocore default of 60 s would outlive it
CLIENT_CONFIG = Config(connect_timeout=3, read_timeout=5, retries={"total_max_attempts": 2})
TRAVEL_MODES = {"car": "Car", "two_wheeler": "Scooter"}


@dataclass(frozen=True)
class Route:
    name: str
    source: str
    approximate: bool
    line: list[tuple[float, float, float]]


class RouteProvider(Protocol):
    def route(self, origin: str, destination: str, mode: str) -> Route: ...


def _norm(place: str) -> str:
    return " ".join(place.strip().lower().split())


def _validate_mode(mode: str) -> None:
    if mode not in TRAVEL_MODES:
        raise ValueError(f"unknown mode {mode!r}")


def _distribute_segment_durations(
    coords: list[list[float]],
    segments: list[tuple[int, int, float]],
    offset_seconds: float,
) -> list[tuple[float, float, float]]:
    """Assign cumulative travel seconds to each [lon, lat] vertex across index spans."""
    times = [offset_seconds] * len(coords)
    cum = offset_seconds
    for start_idx, end_idx, dur in sorted(segments, key=lambda s: s[0]):
        if end_idx <= start_idx:
            cum += dur
            times[start_idx] = max(times[start_idx], cum)
            continue
        dists = [
            distance_km((coords[i][1], coords[i][0]), (coords[i + 1][1], coords[i + 1][0]))
            for i in range(start_idx, end_idx)
        ]
        total_dist = sum(dists)
        count = end_idx - start_idx
        for k, idx in enumerate(range(start_idx, end_idx)):
            share = (dists[k] / total_dist) if total_dist > 0 else (1.0 / count)
            cum += dur * share
            times[idx + 1] = cum
    for i in range(1, len(times)):
        if times[i] < times[i - 1]:
            times[i] = times[i - 1]
    return [(float(lon_lat[1]), float(lon_lat[0]), float(t)) for lon_lat, t in zip(coords, times)]


def _leg_line(leg: dict[str, Any], offset_seconds: float) -> list[tuple[float, float, float]]:
    coords = (leg.get("Geometry") or {}).get("LineString") or []
    if len(coords) < 2:
        return []
    details = leg.get("VehicleLegDetails") or {}
    last = len(coords) - 1

    for items in (details.get("Spans") or [], details.get("TravelSteps") or []):
        if items and any("Duration" in item for item in items):
            segs = []
            for i, item in enumerate(items):
                start = max(0, min(last, int(item.get("GeometryOffset", 0))))
                next_off = items[i + 1].get("GeometryOffset", last) if i + 1 < len(items) else last
                end = max(start, min(last, int(next_off)))
                segs.append((start, end, float(item.get("Duration", 0.0))))
            return _distribute_segment_durations(coords, segs, offset_seconds)

    overview = (details.get("Summary") or {}).get("Overview") or {}
    total_dur = float(overview.get("Duration") or 0.0)
    return _distribute_segment_durations(coords, [(0, last, total_dur)], offset_seconds)


class AmazonLocationRoutes:
    """RouteProvider backed by Amazon Location Places V2 (Geocode) and Routes V2 (CalculateRoutes)."""

    source = "Amazon Location Service"

    def __init__(
        self,
        routes_client: Any = None,
        places_client: Any = None,
        region_name: str | None = None,
    ):
        region = region_name or os.environ.get("AWS_REGION") or os.environ.get("AWS_DEFAULT_REGION")
        self.routes = routes_client or boto3.client("geo-routes", region_name=region, config=CLIENT_CONFIG)
        self.places = places_client or boto3.client("geo-places", region_name=region, config=CLIENT_CONFIG)

    def _geocode(self, query: str) -> tuple[float, float, str]:
        try:
            resp = self.places.geocode(
                QueryText=query.strip(),
                Filter={"IncludeCountries": ["IND"]},
                MaxResults=1,
            )
        except (ClientError, BotoCoreError, TimeoutError, OSError) as exc:
            raise UpstreamError("Place search service failed. Please try again.") from exc

        items = resp.get("ResultItems") or []
        if not items:
            raise PlaceNotFoundError(f"Could not find place: {query.strip()}")
        item = items[0]
        pos = item.get("Position")
        if not pos or len(pos) < 2:
            raise PlaceNotFoundError(f"Could not find coordinates for: {query.strip()}")
        return float(pos[0]), float(pos[1]), str(item.get("Title") or query.strip())

    def route(self, origin: str, destination: str, mode: str) -> Route:
        _validate_mode(mode)
        orig_lon, orig_lat, orig_name = self._geocode(origin)
        dest_lon, dest_lat, dest_name = self._geocode(destination)

        try:
            resp = self.routes.calculate_routes(
                Origin=[orig_lon, orig_lat],
                Destination=[dest_lon, dest_lat],
                TravelMode=TRAVEL_MODES[mode],
                LegGeometryFormat="Simple",
                # Duration alone does not split the route into spans; SpeedLimit does, so slow and fast parts differ
                SpanAdditionalFeatures=["Duration", "SpeedLimit"],
            )
        except ClientError as exc:
            err = exc.response.get("Error", {})
            msg = str(err.get("Message", ""))
            if err.get("Code") == "ValidationException" and any(
                word in msg.lower() for word in ("route", "unreachable", "cannot", "no path")
            ):
                raise RouteNotFoundError(f"No road route found between {orig_name} and {dest_name}.") from exc
            raise UpstreamError("Route service failed. Please try again.") from exc
        except (BotoCoreError, TimeoutError, OSError) as exc:
            raise UpstreamError("Route service failed. Please try again.") from exc

        routes = resp.get("Routes") or []
        if not routes:
            raise RouteNotFoundError(f"No road route found between {orig_name} and {dest_name}.")

        line: list[tuple[float, float, float]] = []
        offset = 0.0
        for leg in routes[0].get("Legs") or []:
            leg_pts = _leg_line(leg, offset)
            if leg_pts:
                line.extend(leg_pts)
                offset = leg_pts[-1][2]

        if len(line) < 2 or line[-1][2] <= 0:
            raise RouteNotFoundError(f"No road route found between {orig_name} and {dest_name}.")

        return Route(
            name=f"{orig_name} to {dest_name}",
            source=self.source,
            approximate=False,
            line=line,
        )


class SavedRoutes:
    """RouteProvider reading pre-saved route JSON files from data/routes/*.json."""

    def __init__(self, routes_dir: Path | str = DEFAULT_ROUTES_DIR):
        self.routes_dir = Path(routes_dir)
        self._entries: list[dict[str, Any]] = []
        self._known_places: set[str] = set()
        if self.routes_dir.exists():
            for path in sorted(self.routes_dir.glob("*.json")):
                data = json.loads(path.read_text(encoding="utf-8"))
                self._entries.append(data)
                for key in ("from", "to"):
                    if key in data and isinstance(data[key], str):
                        self._known_places.add(_norm(data[key]))

    def route(self, origin: str, destination: str, mode: str) -> Route:
        _validate_mode(mode)
        norm_from = _norm(origin)
        norm_to = _norm(destination)
        if norm_from not in self._known_places:
            raise PlaceNotFoundError(f"Could not find place: {origin.strip()}")
        if norm_to not in self._known_places:
            raise PlaceNotFoundError(f"Could not find place: {destination.strip()}")

        for entry in self._entries:
            if _norm(entry.get("from", "")) == norm_from and _norm(entry.get("to", "")) == norm_to:
                modes = entry.get("modes")
                if modes is not None and mode not in modes:
                    continue
                line = [(float(lat), float(lon), float(sec)) for lat, lon, sec in entry["line"]]
                approx = bool(entry.get("approximate", False)) or (mode in entry.get("approximate_modes", ()))
                source = str(entry["source"])
                licence = entry.get("licence")
                if licence and licence not in source:
                    source = f"{source} ({licence})"
                return Route(
                    name=str(entry.get("name") or f"{entry['from']} to {entry['to']}"),
                    source=source,
                    approximate=approx,
                    line=line,
                )

        raise RouteNotFoundError(f"No saved road route from {origin.strip()} to {destination.strip()}.")
