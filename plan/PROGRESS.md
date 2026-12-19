# Progress

T1 to T11 are done. Open: everything under AWS PENDING. Details are in `plan/progress/`.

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

## AWS PENDING

Nothing has run on AWS yet. A person runs these steps, in this order, from the root of the repository. Each command is one line and works in PowerShell and in `sh`. Replace what is in `<...>`. Everything is in `us-east-1`.

### 1. Account (once)

1. Install the AWS CLI and the SAM CLI (`uv tool install aws-sam-cli`), and sign in with a user that is not the root user.
2. In the Billing console, make a monthly AWS Budget with an email alert. The daily limits below bound the use, the budget tells you about the rest.
3. `aws sts get-caller-identity` shows the right account.

### 2. Check the two services that can stop everything

1. A place in India: `aws geo-places geocode --query-text "Greater Noida" --filter IncludeCountries=IND --max-results 1 --region us-east-1`
2. A route by scooter: `aws geo-routes calculate-routes --origin 77.5227 28.4359 --destination 78.0081 27.1767 --travel-mode Scooter --region us-east-1 --query "Routes[0].Summary"`. Try `Car` too.
3. Bedrock: `aws bedrock-runtime converse --model-id us.amazon.nova-2-lite-v1:0 --messages "role=user,content=[{text=Hello}]" --region us-east-1`. If it fails, go on: the template words the explanations.

If routes fail for India, stop and use the replay for the video.

### 3. Backend

1. `sam build`
2. `sam deploy --stack-name fogahead --region us-east-1 --resolve-s3 --capabilities CAPABILITY_IAM`
3. Write down `ApiUrl` from the output. Test: `curl <ApiUrl>/health` (PowerShell: `curl.exe`) gives `{"ok": true}`.

### 4. Website on Amplify Hosting

1. Build with the address of the API. `sh`: `VITE_API_URL=<ApiUrl> npm run build -w web`. PowerShell: `$env:VITE_API_URL="<ApiUrl>"; npm run build -w web`
2. `tar -a -c -f fogahead-web.zip -C web/dist .` on Windows; `cd web/dist && zip -r ../../fogahead-web.zip .` on a Mac. `index.html` must be at the top of the zip. Do not commit the zip.
3. Amplify console, Create new app, Deploy without Git, upload the zip. Write down the site's address, without a `/` at the end.

### 5. Telegram

1. In Telegram, ask @BotFather for `/newbot` and keep the token. Do not put it in a chat, a file or a command.
2. `.venv/Scripts/python.exe scripts/telegram_setup.py <ApiUrl>` on Windows, `.venv/bin/python ...` on a Mac. It asks for the token, stores both secrets in Parameter Store and sets the webhook.

### 6. Connect them

1. `sam deploy --stack-name fogahead --region us-east-1 --resolve-s3 --capabilities CAPABILITY_IAM --parameter-overrides WebOrigin=<site address> TelegramBot=<bot name without @>`
2. Every later deploy needs the same `--parameter-overrides`. To raise a daily limit, add `DailyChecks=<number>`.

### 7. Try it

1. On the site: the replay of 30 December 2025, Greater Noida to Agra, 06:00, 09:00 and 10:00. The distance can differ from 162.2 km, because the route is Amazon's. Change VIDEO.md if it does.
2. A live trip between two other places, by two-wheeler.
3. The explanation says "Worded by AI". If it says standard wording, look for `"job": "explain"` in the log.
4. Save a commute, connect Telegram on a phone, and get the "connected" message.
5. Save a commute that leaves in 45 minutes. The log of `AlertsFunction` shows it as `due`. A message comes only if dense fog is forecast.
6. `sam logs --stack-name fogahead --region us-east-1` shows no places, keys or chat ids.

### 8. Android and iOS

Run these in `mobile`, with a free Expo account:

1. `npx eas-cli@latest login`, then `npx eas-cli@latest init`
2. `npx eas-cli@latest env:set --name FOGAHEAD_API_URL --value <ApiUrl> --environment preview --visibility plaintext` (older versions call it `env:create`)
3. `npx eas-cli@latest build -p android --profile preview` gives a link to an APK. Install it on a phone and try the reminder, which no test has covered.
4. iOS: `npx eas-cli@latest build -p ios --profile preview`. Installing on an iPhone needs a paid Apple Developer account. Without one, show the app in Expo Go or on Android.

### 9. After the event

`sam delete --stack-name fogahead --region us-east-1`, delete the Amplify app, the two parameters under `/fogahead/`, and the bot. This deletes all saved commutes.
