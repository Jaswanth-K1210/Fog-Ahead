# FogAhead API contract

The backend, the website and the app are built against this file. The TypeScript form is `packages/shared/src/types.ts`; change both together.

## Conventions

- JSON in and out, UTF-8. Request bodies are at most 32 KB.
- Every timestamp in an answer is ISO 8601 in IST, for example `2025-12-30T06:00:00+05:30`. Timestamps in a request must carry an offset.
- Distances are km, visibility is metres, temperature is °C, wind is km/h.
- `null` means "not known". Show a missing visibility as "no forecast", never as clear.
- Never call a trip or a departure time "safe". Say where fog is expected.

### Errors

Every error from our code has this body. `message` is plain English that a client may show.

```json
{"error": {"code": "invalid_request", "message": "Choose two different places."}}
```

| Status | code | When |
| --- | --- | --- |
| 400 | `invalid_request` | Body is not JSON, or a field is missing, unknown in value or out of range |
| 401 | `key_required` | `/commutes` without a valid `X-FogAhead-Key` |
| 403 | `forbidden` | `/telegram` with a wrong or missing secret header |
| 404 | `not_found` | No such endpoint or commute |
| 404 | `place_not_found` | `from` or `to` is not a place we can find in India |
| 404 | `route_not_found` | No road route between the two places |
| 429 | `busy` | Today's limit for everybody together is used up (`/check`, `POST /commutes`) |
| 413 | `too_large` | Body over 32 KB |
| 500 | `internal` | A fault on our side |
| 502 | `upstream` | The route or weather service failed or timed out. The client may retry |

API Gateway sends its own 429 and 503 with the body `{"message": "..."}`, so a client must accept an error without `error`. Our own 429 has the body above. The shared client turns every failure into an `ApiError`.

### Fog bands

| band | Visibility | Label |
| --- | --- | --- |
| `very_dense` | under 50 m | Very dense fog |
| `dense` | 50 to 199 m | Dense fog |
| `moderate` | 200 to 499 m | Moderate fog |
| `light` | 500 to 999 m | Light fog |
| `clear` | 1,000 m and above | Clear |
| `no_forecast` | `null` | No forecast |

The server decides the band. Labels, colours and icon names (Lucide) are in `packages/shared/src/bands.ts`. The bands are a product choice, not an official scale.

## GET /health

Request: no body. Answer `200`: `{"ok": true}`. Errors: none of its own.

## POST /check

Checks one trip.

| Field | Type | Rule |
| --- | --- | --- |
| `from`, `to` | string | Place names, 2 to 100 characters, not the same place. The server finds the place. The route may be at most 1,000 km (400 `invalid_request`) |
| `mode` | `car` or `two_wheeler` | Required |
| `depart` | ISO timestamp, optional | Live: defaults to now, must not be in the past (5 minutes of grace) and must be inside the forecast. Replay: must fall on `replay_date` in IST; defaults to 06:00 |
| `replay_date` | `YYYY-MM-DD`, optional | A past day in IST, from `2016-01-01` on (where the archive starts). Uses the archived forecast of that day |
| `window_hours` | integer 1 to 6, optional | How far after `depart` departures are tried, every 30 minutes, both ends included. Default 3 |

```json
{"from": "Greater Noida", "to": "Agra", "mode": "car", "replay_date": "2025-12-30", "depart": "2025-12-30T06:00:00+05:30", "window_hours": 5}
```

With the default of 3 hours, a check from 06:00 ends at 09:00. The replay story needs 10:00, so the replay asks for 5.

Answer `200`. A complete one is `packages/shared/fixtures/replay-2025-12-30.json`.

| Field | Type | Meaning |
| --- | --- | --- |
| `route` | `{name, km, approximate, source}` | `approximate` is true when the line is not real road geometry; the client must say so |
| `mode` | string | As asked |
| `depart`, `arrive` | timestamp | The departure asked for, and its arrival |
| `points` | array | The trip at `depart`, in route order, first point at km 0 |
| `points[].km` | number | Distance from the start |
| `points[].eta` | timestamp | When the traveller reaches the point |
| `points[].visibility_m` | number or null | Forecast for the hour of `eta` |
| `points[].band` | band | See above |
| `points[].temp_c`, `wind_kmh` | number or null | Forecast for the hour of `eta` |
| `points[].feels_like_c` | number or null | Wind chill while riding. Always null for `car`, and null when temperature or wind is missing |
| `fog_km` | number | km in dense fog: a stretch counts if either end is under 200 m |
| `unknown_km` | number | km where one end or both has no forecast. If it is above 0, show it next to `fog_km`. A stretch with one end missing and the other under 200 m counts in both |
| `options` | array of `{depart, fog_km, unknown_km, arrive, points}` | Every departure tried, earliest first. `options[0]` is the trip at `depart`. Each has its own `points`, so a departure slider needs no further call |
| `best_leave` | `{depart, fog_km, arrive}` or null | The option with the least `fog_km`, the earliest on a tie. Options with `unknown_km` above 0 are left out; null when none is left |
| `forecast` | `{source, made_at, replay}` | `made_at` is when the server got the forecast from the source (the source does not give its model run time), or null when not known. `replay: true` must be labelled "Replay of an archived forecast" |

Errors: 400, 404 `place_not_found`, 404 `route_not_found`, 413, 500, 502. A failed forecast is a 502, never an answer that looks clear.

## Commutes

There is no sign-in. The client makes a random key once (32 to 128 characters of `A-Z a-z 0-9 _ -`, from a cryptographic random source), keeps it on the device and sends it as `X-FogAhead-Key`. The key is the only way to reach its commutes, so it is never put in a URL or a log, and the server stores only its SHA-256 hash.

A commute:

```json
{
  "id": "c_example",
  "from": "Greater Noida", "to": "Agra", "mode": "car",
  "leave_time": "07:00", "days": ["mon", "tue"], "language": "en",
  "created_at": "2026-12-18T20:00:00+05:30",
  "telegram": {"linked": false, "code": "EXAMPLE", "url": "https://t.me/example_bot?start=EXAMPLE"}
}
```

`telegram.code` is null once linked. `telegram.url` is null when linked or when no bot is configured. The chat id is never returned.

### POST /commutes

Request: `from`, `to` and `mode` as in `/check`; `leave_time` as `HH:MM` in IST; `days`, 1 to 7 different values of `mon tue wed thu fri sat sun`; `language`, `en` or `hi`. All are required. A key can hold at most 10 commutes.

Answer `201`: the commute. Errors: 400 (also when the key already holds 10), 401, 404 `place_not_found`, 404 `route_not_found`, 413, 500, 502.

### GET /commutes

Request: no body. Answer `200`: `{"commutes": [commute, ...]}`, oldest first, empty for a key not seen before. Errors: 401, 500.

### DELETE /commutes/{id}

Request: no body. Answer `204` with no body. Errors: 401, 404 `not_found` (also when the commute belongs to another key), 500.

## POST /explain

Puts a check result into one or two sentences. It never changes a number or a decision.

Request: `{"result": <a /check answer>, "language": "en" | "hi"}`. Leave out `options[].points`, as the shared client does, to stay under the size limit.

The server must treat `result` as untrusted: validate it, and pass only known fields to the model.

Answer `200`:

```json
{"text": "...", "language": "en", "source": "bedrock"}
```

`source` is `template` when Bedrock failed or its daily limit is used up, or its text had a number that is not in the result, left out a distance or the best time, or broke another wording rule. That is still a 200. Errors: 400, 413, 500.

## POST /telegram

The webhook that Telegram calls. Clients never call it.

Request: a Telegram `Update` object, with the header `X-Telegram-Bot-Api-Secret-Token`. `/start <code>` links the chat to the commute with that code; a code works once, and the chat gets a message that it is connected. Other updates, and an `update_id` seen before, are ignored.

Answer `200`: `{"ok": true}`, also for ignored updates and unknown codes, so that Telegram does not send them again. Errors: 400 (not JSON), 403, 413, 500.
