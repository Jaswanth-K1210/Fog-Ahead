# FogAhead

FogAhead tells a car or two-wheeler commuter in North India where dense fog is expected on their road **at the time they get there**, and when to leave to meet less of it.

A weather app shows the fog at your door now. FogAhead places a point every 5 km on the route, works out when you reach each one, and reads the forecast for that place and hour. It does the same for later departures and picks the one with the least dense fog.

![A replay of 30 December 2025, Greater Noida to Agra](docs/screens/web-replay-1440.png)

On the archived forecast of 30 December 2025, Greater Noida to Agra by car, 162.2 km (`scripts/demo_numbers.py`):

| Leave | Dense fog | Arrive |
| --- | --- | --- |
| 06:00 | 162.2 km | 08:12 |
| 09:00 | 150 km | 11:12 |
| 10:00 | 0 km | 12:12 |

Leaving at 09:00 hardly helps: the fog clears later further along, so the car drives into it.

## What it does

- Checks any trip in India, live or as a labelled replay of a past day, by car or two-wheeler.
- Shows the road coloured by fog, with a slider for the departure time, the best time to leave and what it costs.
- Shows two-wheeler riders the feels-like cold at riding speed.
- Saves commutes and sends one Telegram message, in English or Hindi, on mornings with dense fog expected.
- Explains the result in plain English or Hindi. Amazon Bedrock only words it: fixed rules make every number and decision, and a text with a number that is not in the result is thrown away.

A missing forecast is shown as "no forecast", never as clear. It is a forecast for an area and can be wrong. Look at the road before you decide.

## Run it on your computer

Needs Python 3.12, Node 22 and the internet (forecasts). It needs no AWS account: AWS, Telegram and Bedrock are local fakes.

```sh
python3.12 scripts/check.py backend shared    # Windows: py -3.12. Makes .venv and node_modules, runs tests
python3.12 scripts/local.py                   # the API on http://127.0.0.1:8787
```

In a second terminal, the website on http://localhost:5173:

```sh
VITE_API_URL=http://127.0.0.1:8787 npm run dev -w web
```

In PowerShell: `$env:VITE_API_URL="http://127.0.0.1:8787"; npm run dev -w web`

For the app on a phone, start the API with `--host 0.0.0.0`, set `FOGAHEAD_API_URL` to `http://<your computer's address>:8787` and run `npx expo start --clear` in `mobile`.

Only two routes are saved for local use: Greater Noida to Agra, and Noida Sector 18 to Connaught Place. On AWS, Amazon Location Service finds any route in India of up to 1,000 km.

| Command | What it does |
| --- | --- |
| `scripts/check.py all` | Every check: backend, SAM template, shared code, website, app. Needs the SAM CLI |
| `npm test -w mobile` | The app's tests |
| `node scripts/integration.mjs` | Runs the real backend, website and app together three times, and takes `docs/screens` |
| `scripts/local.py --clock 2025-12-30T06:15` | The API on a foggy morning, to show the Telegram alert (printed to the log) |
| `scripts/demo_numbers.py` | The numbers in the docs and the video |

## How it is built

```text
website (React)  app (Expo)        Telegram
        \           |                 |  ^
         v          v                 v  |
        API Gateway (HTTP API) --> Lambda: api ----> Amazon Location Service (place, route)
                                      |    |-------> Open-Meteo (forecast, outside AWS)
                                      |    '-------> Amazon Bedrock (wording only)
                                      v
                                  DynamoDB  <------ Lambda: alerts <-- EventBridge Scheduler, every 5 minutes
```

| AWS service | Job | File |
| --- | --- | --- |
| Amazon Location Service | Finds the places and the road route with travel times | `backend/fog/routes.py` |
| AWS Lambda | The API and the morning alert job | `backend/handlers.py` |
| Amazon API Gateway | Public HTTP API, throttling, CORS | `template.yaml` |
| Amazon DynamoDB | Commutes, forecast cache, alerts sent, daily limits | `backend/fog/commutes.py`, `forecast.py`, `budget.py` |
| Amazon EventBridge Scheduler | Starts the alert job | `template.yaml` |
| Amazon Bedrock (Nova 2 Lite) | Words the result | `backend/fog/explain.py` |
| AWS Systems Manager Parameter Store | The Telegram token and webhook secret | `scripts/telegram_setup.py` |
| Amazon CloudWatch Logs | Logs without places, keys or chat ids, kept for 14 days | `template.yaml` |
| AWS Amplify Hosting | The website | `plan/PROGRESS.md` |
| AWS SAM | Deploys the backend | `template.yaml` |

The rules are in `backend/fog/rules.py`, the API in [CONTRACT.md](CONTRACT.md), the types and client for both front ends in `packages/shared`. The deploy steps are under "AWS PENDING" in [plan/PROGRESS.md](plan/PROGRESS.md).

## Privacy and cost

There is no sign-in. A commute belongs to a random key that stays on the device, and the server keeps only its hash. A linked commute keeps its Telegram chat id until the commute is deleted. The API has a daily limit on trips, explanations and alerts, for everybody together, so that a public link cannot run up a bill.

Data, fonts and icons: [CREDITS.md](CREDITS.md).
