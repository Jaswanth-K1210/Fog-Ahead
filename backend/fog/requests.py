"""Checks what a client sent against CONTRACT.md. Every failure is an InvalidRequestError with a message for people."""
from __future__ import annotations

import base64
import binascii
import json
import math
import re
from datetime import date, datetime, timedelta
from typing import Any

from .errors import InvalidRequestError, TooLargeError
from .forecast import FORECAST_DAYS
from .rules import IST

MAX_BODY_BYTES = 32 * 1024
MODES = ("car", "two_wheeler")
DAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
LANGUAGES = ("en", "hi")
FIRST_REPLAY = date(2016, 1, 1)  # the archive refuses earlier days


def body(event: dict) -> dict[str, Any]:
    raw = event.get("body") or ""
    try:
        data = base64.b64decode(raw) if event.get("isBase64Encoded") else raw.encode()
        if len(data) > MAX_BODY_BYTES:
            raise TooLargeError("The request is too large.")
        parsed = json.loads(data)
    except (ValueError, binascii.Error, RecursionError) as exc:
        raise InvalidRequestError("The request body must be JSON.") from exc
    if not isinstance(parsed, dict):
        raise InvalidRequestError("The request body must be a JSON object.")
    return parsed


def _choice(data: dict, field: str, allowed: tuple[str, ...]) -> str:
    value = data.get(field)
    if not isinstance(value, str) or value not in allowed:
        raise InvalidRequestError(f"{field} must be one of: {', '.join(allowed)}.")
    return value


def _place(data: dict, field: str) -> str:
    value = data.get(field)
    name = " ".join(value.split()) if isinstance(value, str) else ""
    if not 2 <= len(name) <= 100 or not name.isprintable():
        raise InvalidRequestError(f"{field} must be a place name of 2 to 100 characters.")
    return name


def trip(data: dict) -> dict[str, str]:
    origin, destination = _place(data, "from"), _place(data, "to")
    if origin.casefold() == destination.casefold():
        raise InvalidRequestError("Choose two different places.")
    return {"from": origin, "to": destination, "mode": _choice(data, "mode", MODES)}


def timestamp(value: Any, field: str) -> datetime:
    try:
        when = datetime.fromisoformat(value)
        if when.tzinfo is None:
            raise ValueError("no offset")
        return when.astimezone(IST)
    except (TypeError, ValueError, OverflowError) as exc:
        raise InvalidRequestError(f"{field} must be a time with an offset, like 2025-12-30T06:00:00+05:30.") from exc


def number(value: Any, field: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not 0 <= value <= 10_000 or not math.isfinite(value):
        raise InvalidRequestError(f"{field} must be a number from 0 to 10000.")
    return value


def check(data: dict, now: datetime) -> dict[str, Any]:
    """The /check request with its defaults filled in. `now` is an aware time in IST."""
    out: dict[str, Any] = trip(data)
    window = data.get("window_hours")
    window = 3 if window is None else window
    if type(window) is not int or not 1 <= window <= 6:
        raise InvalidRequestError("window_hours must be a whole number from 1 to 6.")
    depart = None if data.get("depart") is None else timestamp(data["depart"], "depart")

    day = data.get("replay_date")
    if day is None:
        depart = depart or now
        if depart < now - timedelta(minutes=5):
            raise InvalidRequestError("depart is in the past. Use replay_date for a past day.")
        if depart.date() >= now.date() + timedelta(days=FORECAST_DAYS):
            raise InvalidRequestError("depart is later than the forecast reaches.")
    else:
        try:
            parsed = date.fromisoformat(day)
            if parsed.isoformat() != day:  # fromisoformat also reads 20251230 and 2025-W01-1
                raise ValueError("not YYYY-MM-DD")
        except (TypeError, ValueError) as exc:
            raise InvalidRequestError("replay_date must look like 2025-12-30.") from exc
        if not FIRST_REPLAY <= parsed < now.date():
            raise InvalidRequestError(f"replay_date must be a past day, from {FIRST_REPLAY} on.")
        day = parsed
        depart = depart or datetime(day.year, day.month, day.day, 6, tzinfo=IST)
        if depart.date() != day:
            raise InvalidRequestError("depart must be on replay_date.")
    return {**out, "depart": depart, "replay_date": day, "window_hours": window}


def commute(data: dict) -> dict[str, Any]:
    out: dict[str, Any] = trip(data)
    leave = data.get("leave_time")
    if not isinstance(leave, str) or not re.fullmatch(r"([01][0-9]|2[0-3]):[0-5][0-9]", leave):
        raise InvalidRequestError("leave_time must look like 07:00.")
    days = data.get("days")
    if not isinstance(days, list) or not days or any(not isinstance(d, str) or d not in DAYS for d in days) \
            or len(set(days)) != len(days):
        raise InvalidRequestError(f"days must be different values of: {', '.join(DAYS)}.")
    return {**out, "leave_time": leave, "days": sorted(days, key=DAYS.index), "language": _choice(data, "language", LANGUAGES)}


def explain(data: dict) -> tuple[dict[str, Any], str]:
    """The facts an explanation may use, and the language. Everything else in `result` is dropped: it is untrusted."""
    language = _choice(data, "language", LANGUAGES)
    result = data.get("result")
    if not isinstance(result, dict) or not isinstance(result.get("route"), dict):
        raise InvalidRequestError("result must be the answer of a check.")
    best = result.get("best_leave")
    if best is not None and not isinstance(best, dict):
        raise InvalidRequestError("best_leave must be an object or null.")
    return {
        "km": number(result["route"].get("km"), "route.km"),
        "depart": timestamp(result.get("depart"), "depart"),
        "arrive": timestamp(result.get("arrive"), "arrive"),
        "fog_km": number(result.get("fog_km"), "fog_km"),
        "unknown_km": number(result.get("unknown_km"), "unknown_km"),
        "best_leave": None if best is None else {
            "depart": timestamp(best.get("depart"), "best_leave.depart"),
            "arrive": timestamp(best.get("arrive"), "best_leave.arrive"),
            "fog_km": number(best.get("fog_km"), "best_leave.fog_km"),
        },
    }, language
