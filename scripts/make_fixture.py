"""Writes the 30 Dec 2025 replay that the website and the app carry: .venv/bin/python scripts/make_fixture.py

It is the answer of POST /check itself, for the saved road route and the recorded forecast, so the bundled replay and
the API never show different numbers.
"""
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
import handlers
from fog import requests
from fog.forecast import FileForecast
from fog.routes import SavedRoutes

OUT = ROOT / "packages/shared/fixtures/replay-2025-12-30.json"
RECORDED = ROOT / "backend/tests/recorded/open-meteo-replay.json"
TRIP = {"from": "Greater Noida", "to": "Agra", "mode": "car", "replay_date": "2025-12-30", "window_hours": 5}


def build():
    real = handlers.route_provider, handlers.forecast_provider
    handlers.route_provider, handlers.forecast_provider = SavedRoutes, lambda replay: FileForecast(RECORDED, replay=replay)
    try:
        return handlers.run_check(requests.check(TRIP, handlers.now()))
    finally:
        handlers.route_provider, handlers.forecast_provider = real


if __name__ == "__main__":
    OUT.write_text(json.dumps(build(), ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print("wrote", OUT.relative_to(ROOT), OUT.stat().st_size, "bytes")
