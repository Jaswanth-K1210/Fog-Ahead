"""Writes the 30 Dec 2025 replay fixture from prototype/ahead.py: python3.12 scripts/make_fixture.py"""
import json, pathlib, sys
from datetime import datetime, timedelta

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "prototype"))
import ahead

OUT = ROOT / "packages/shared/fixtures/replay-2025-12-30.json"
DAY = datetime.fromisoformat("2025-12-30T00:00:00+05:30")
EARLIEST, LATEST = 6 * 60, 11 * 60  # the window prototype/ahead.py prints

iso = lambda minute: (DAY + timedelta(seconds=int(minute * 60))).isoformat()


def option(leave):
    ride = ahead.ride(leave)
    points = [{
        "km": km, "eta": iso(t), "visibility_m": vis,
        "band": ahead.band(vis).removesuffix(" fog").replace(" ", "_"),
        # The prototype has temperatures for the first checkpoint only, and no hourly wind.
        "temp_c": ahead.TEMP[i][int(t // 60)] if i < len(ahead.TEMP) else None,
        "wind_kmh": None, "feels_like_c": None,
    } for i, (_, km, t, vis) in enumerate(ride)]
    return {"depart": iso(leave), "fog_km": ahead.fog_km(ride), "unknown_km": 0, "arrive": iso(ride[-1][2]), "points": points}


def build():
    archive = json.loads((ROOT / "data/replay-2025-12-30.json").read_text())
    assert [p["visibility_m"] for p in archive["points"]] == ahead.VIS, "prototype and archive disagree"
    options = [option(m) for _, m in ahead.best_leave(EARLIEST, LATEST)]
    first, best = options[0], min(options, key=lambda o: o["fog_km"])  # min keeps the earliest on a tie
    return {
        "route": {"name": f"{ahead.PTS[0][0]} to {ahead.PTS[-1][0]}", "km": first["points"][-1]["km"],
                  "approximate": True, "source": "Straight lines between approximate checkpoints"},
        "mode": "car",
        **first,
        "best_leave": {k: best[k] for k in ("depart", "fog_km", "arrive")},
        "options": options,
        "forecast": {"source": archive["source"], "made_at": None, "replay": True},
    }


if __name__ == "__main__":
    OUT.write_text(json.dumps(build(), indent=1) + "\n")
    print("wrote", OUT.relative_to(ROOT))
