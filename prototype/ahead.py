"""Prototype of the FogAhead core: route points + hourly forecast -> what you meet, and when to leave."""
import math
# Real archived forecast (Open-Meteo historical forecast API), 30 Dec 2025, IST hours 0..23.
# Points are approximate stand-ins for Yamuna Expressway; the product gets geometry from Amazon Location.
PTS = [("Greater Noida", 28.4359, 77.5227), ("Jewar", 28.2250, 77.5651), ("Tappal", 27.9438, 77.7227),
       ("Mathura", 27.5923, 77.6906), ("Agra", 27.2408, 78.0602)]
VIS = [[60,80,100,120,120,80,100,100,80,80,9560,11960,13440,14340,15100,15760,15120,15120,15120,14360,14360,13480,13480,9580],
       [460,140,100,100,80,80,80,80,80,80,9260,10520,13060,13940,13940,13940,13080,13080,13080,13080,13100,13100,13100,10560],
       [80,80,80,80,80,60,60,60,60,80,540,10040,11080,12500,12520,13360,12520,11100,10060,8820,6340,700,140,60],
       [60,80,80,80,80,60,60,60,60,60,80,6940,10560,11940,11940,11940,11940,10580,9580,8400,8400,6020,900,80],
       [80,80,80,100,100,60,60,80,60,80,120,8760,9900,11560,11600,11600,11620,9980,8920,7580,7580,5120,160,60]]
TEMP = [[8.1,7.6,7.4,7.1,6.8,7.6,8.2,8.5,9.4,10.6,13.3,15.4,17.7,19.2,20.1,20.3,18.7,15.6,14.2,13.4,12.7,11.7,10.6,9.0]]

BANDS = [(50, "very dense fog"), (200, "dense fog"), (500, "moderate fog"), (1000, "light fog"), (10**9, "clear")]
def band(v): return next(n for lim, n in BANDS if v < lim)

def km(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[1], a[2], b[1], b[2]))
    h = math.sin((la2-la1)/2)**2 + math.cos(la1)*math.cos(la2)*math.sin((lo2-lo1)/2)**2
    return 6371 * 2 * math.asin(math.sqrt(h))

def ride(leave_min, speed=80):
    """For each point: km from start, arrival minute, visibility the forecast gives for that hour."""
    out, d = [], 0.0
    for i, p in enumerate(PTS):
        if i: d += km(PTS[i-1], p)
        t = leave_min + d / speed * 60
        h = int(t // 60)
        out.append((p[0], round(d), t, VIS[i][h] if h < 24 else None))
    return out

def fog_km(r):
    """km driven where the forecast is under 200 m (segment counts if either end is)."""
    return sum(b[1]-a[1] for a, b in zip(r, r[1:]) if min(a[3], b[3]) < 200)

def best_leave(earliest, latest, step=30, speed=80):
    opts = [(fog_km(ride(m, speed)), m) for m in range(earliest, latest+1, step)]
    return opts

def wind_chill(t, wind_kmh, ride_kmh):
    v = wind_kmh + ride_kmh
    if t > 10 or v < 4.8: return t
    return 13.12 + 0.6215*t - 11.37*v**0.16 + 0.3965*t*v**0.16

hm = lambda m: f"{int(m)//60:02}:{int(m)%60:02}"
if __name__ == "__main__":
    for leave in (6*60, 9*60, 10*60):
        r = ride(leave)
        print("leave", hm(leave), "| fog km", fog_km(r), "| arrive", hm(r[-1][2]))
        for n, d, t, v in r: print(f"   km {d:>3} {n:<13} {hm(t)}  {v:>6} m  {band(v)}")
    print([(hm(m), f) for f, m in best_leave(6*60, 11*60)])
    print("feels-like at 06:00 riding 40 km/h:", round(wind_chill(7.6, 4.6, 40), 1), "vs", 7.6)
