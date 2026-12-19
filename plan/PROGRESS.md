# Progress

T1 to T10 are done. Open: T11 (review, docs, the AWS PENDING list). Details are in `plan/progress/`.

## T10: the whole product on one laptop, 19 December 2026

`node scripts/integration.mjs` starts the real backend (fake AWS, fake Telegram, fake Bedrock), the built website and the web build of the app, and goes through the screens three times. The forecasts come from Open-Meteo over the internet. The app and the website use the laptop's LAN address. The alert runs on a second backend whose clock stands at 30 December 2025, 06:15.

The script compares the full results of the rounds. This is the same output, shortened to the main numbers:

```text
== round 1
website replay: 162.2 km; dense fog {'06:00': 162.2, '09:00': 150, '10:00': 0}; best 2025-12-30T10:00:00+05:30
website live: Greater Noida to Agra, 162.2 km, live, dense fog 0 km, no forecast 0 km
website two-wheeler: Noida Sector 18 to Connaught Place, 15.9 km, live, dense fog 0 km, no forecast 0 km
website commute: saved, connected to Telegram, deleted
app replay: 162.2 km at 06:00; Leaving at 10:00, arriving at 12:12
app two-wheeler: Noida Sector 18 to Connaught Place, 15.9 km, live, dense fog 0 km, no forecast 0 km
app commute: saved and deleted
alert:
[fake Telegram] to chat 501: Fog expected: Greater Noida - Agra, 07:00
If you leave at 07:00, dense fog is expected on 162.2 km of the route. The least dense fog, 0 km, is expected if you leave at 10:00 and arrive at 12:12.

== round 2
website replay: 162.2 km; dense fog {'06:00': 162.2, '09:00': 150, '10:00': 0}; best 2025-12-30T10:00:00+05:30
website live: Greater Noida to Agra, 162.2 km, live, dense fog 0 km, no forecast 0 km
website two-wheeler: Noida Sector 18 to Connaught Place, 15.9 km, live, dense fog 0 km, no forecast 0 km
website commute: saved, connected to Telegram, deleted
app replay: 162.2 km at 06:00; Leaving at 10:00, arriving at 12:12
app two-wheeler: Noida Sector 18 to Connaught Place, 15.9 km, live, dense fog 0 km, no forecast 0 km
app commute: saved and deleted
alert:
[fake Telegram] to chat 502: कोहरे का अनुमान: Greater Noida - Agra, 07:00
07:00 बजे निकलने पर 162.2 किमी पर घना कोहरा मिलने का अनुमान है। घना कोहरा सबसे कम, 0 किमी, 10:00 बजे निकलने पर मिलने का अनुमान है, और आप 12:12 बजे पहुँचेंगे।

== round 3
website replay: 162.2 km; dense fog {'06:00': 162.2, '09:00': 150, '10:00': 0}; best 2025-12-30T10:00:00+05:30
website live: Greater Noida to Agra, 162.2 km, live, dense fog 0 km, no forecast 0 km
website two-wheeler: Noida Sector 18 to Connaught Place, 15.9 km, live, dense fog 0 km, no forecast 0 km
website commute: saved, connected to Telegram, deleted
app replay: 162.2 km at 06:00; Leaving at 10:00, arriving at 12:12
app two-wheeler: Noida Sector 18 to Connaught Place, 15.9 km, live, dense fog 0 km, no forecast 0 km
app commute: saved and deleted
alert:
[fake Telegram] to chat 503: Fog expected: Greater Noida - Agra, 07:00
If you leave at 07:00, dense fog is expected on 162.2 km of the route. The least dense fog, 0 km, is expected if you leave at 10:00 and arrive at 12:12.

ALL 3 ROUNDS GAVE THE SAME RESULT
```

Live numbers change with the weather.

### Screenshots

- `docs/screens/app-commutes-375.png`
- `docs/screens/app-replay-0600-375.png`
- `docs/screens/app-replay-1000-375.png`
- `docs/screens/app-save-375.png`
- `docs/screens/app-two-wheeler-375.png`
- `docs/screens/web-commutes-1440.png`
- `docs/screens/web-commutes-375.png`
- `docs/screens/web-live-1440.png`
- `docs/screens/web-live-375.png`
- `docs/screens/web-replay-1440.png`
- `docs/screens/web-replay-375.png`
- `docs/screens/web-two-wheeler-1440.png`
- `docs/screens/web-two-wheeler-375.png`

All were made by round 1. The explanation in them is the local fake of Bedrock and says so.
