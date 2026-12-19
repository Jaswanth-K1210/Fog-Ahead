"""Prints every number that the docs and the video use: .venv/bin/python scripts/demo_numbers.py

The replay of 30 December 2025 through the real rules, on the saved routes. The Agra trips use the recorded forecast
and need no internet. The city trip asks Open-Meteo.
"""
import os
import pathlib
import sys

import certifi

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
os.environ.setdefault("AWS_DEFAULT_REGION", "us-east-1")
os.environ.setdefault("SSL_CERT_FILE", certifi.where())
import handlers
from fog import requests
from fog.forecast import FileForecast, OpenMeteoReplay
from fog.routes import SavedRoutes

handlers.route_provider = SavedRoutes
for start, end, mode in (("Greater Noida", "Agra", "car"), ("Greater Noida", "Agra", "two_wheeler"),
                         ("Noida Sector 18", "Connaught Place", "two_wheeler")):
    recorded = end == "Agra"
    handlers.forecast_provider = lambda replay: (
        FileForecast(ROOT / "backend/tests/recorded/open-meteo-replay.json", replay=True) if recorded else OpenMeteoReplay())
    trip = {"from": start, "to": end, "mode": mode, "replay_date": "2025-12-30", "window_hours": 5}
    r = handlers.run_check(requests.check(trip, handlers.now()))
    print(f"\n{r['route']['name']}, {mode}, {r['route']['km']} km, approximate: {r['route']['approximate']}")
    for o in r["options"]:
        line = f"leave {o['depart'][11:16]}  arrive {o['arrive'][11:16]}  dense fog {o['fog_km']} km  no forecast {o['unknown_km']} km"
        seen = [p["visibility_m"] for p in o["points"] if p["visibility_m"] is not None]
        line += f"  lowest visibility {min(seen):.0f} m" if seen else ""
        cold = [p for p in o["points"] if p["feels_like_c"] is not None]
        if cold:
            p = min(cold, key=lambda p: p["feels_like_c"])
            line += f"  coldest at km {p['km']:g}: feels like {p['feels_like_c']} C, air {p['temp_c']} C"
        print(line)
    best = r["best_leave"]
    print("best", best and (best["depart"][11:16], best["fog_km"]))
