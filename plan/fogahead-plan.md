# FogAhead: route idea build plan

Dec 18, 2026 · @jaswanth

FogAhead tells a car or two-wheeler commuter where fog will be on their route when they reach it, and when to leave to avoid it. Working name; rename freely.

## Verdict: route idea or Baraat OS

**The route idea makes the better presentation and demo.** The exception: if the Baraat OS build from Thursday night already passes its checks, stay with that, because a finished product beats a half-built one.

The demo is now backed by real data. On the morning of 30 December 2025, archived forecasts put visibility at 60 to 120 m at all five checkpoints between Greater Noida and Agra until about 10 AM. FogAhead’s rules, run on that data, give this answer:

| Leave at | Distance in dense fog | Arrive Agra |
| --- | --- | --- |
| 06:00 | All 151 km | 07:53 |
| 09:00 | All 151 km | 10:53 |
| 10:00 | 0 km | 11:53 |

Leaving at 9 does not help, because the fog clears later in the south and the car drives into it. That is a finding no weather app shows, and it is the moment the video is built around.

| What judges look for | Route idea | Baraat OS |
| --- | --- | --- |
| Problem judges recognise | Fog on the road, which everyone in North India knows | Wedding pickups, a narrower case |
| Real data | Live forecast, plus real archived foggy mornings for the video | Train delays are simulated |
| AWS story | Amazon Location Service routes the trip, which few student teams use | Bedrock, SQS and Polly |
| Picture on screen | A route on a map, coloured by fog when you reach each part | A board of cars and times |
| Build size by Sunday | Smaller: route, forecast, rules, map | Larger: ticket reading, queue, re-planning |

Distances here are straight lines between approximate checkpoints. The real build takes the road geometry from Amazon Location Service, which makes the trip about 165 km.

## How it works

FogAhead checks each part of the route at the hour you will reach it, not the fog at your doorstep now.

*Diagram: Fog is checked where and when you will be, then rules pick when to leave (How FogAhead answers one trip)*

A saved commute runs the same check on its own every morning. Fog reports from people ahead override the forecast for their stretch of road.

## AWS: what each service does

AWS does the routing, the scheduling, the AI and the hosting. The fog decision itself is plain, tested Python, so the same inputs always give the same answer.

| Service | Job in FogAhead | Must have? |
| --- | --- | --- |
| [Amazon Location Service](https://docs.aws.amazon.com/location/latest/developerguide/calculate-routes.html) | Turns origin and destination into a road route with travel times. Car mode for cars, scooter mode for two-wheelers. Also searches place names and draws the map | Yes, the core |
| AWS Lambda | Runs the route check, the morning alert job and the fog report reader | Yes |
| Amazon API Gateway (HTTP API) | The public API the board and the bot call, with throttling | Yes |
| Amazon DynamoDB | Saved commutes, cached forecasts, fog reports (each expires after 45 minutes) and alerts already sent | Yes |
| Amazon EventBridge Scheduler | Wakes up 45 minutes before each saved commute and runs the check | Yes |
| AWS Amplify Hosting | Serves the web app | Yes |
| Amazon Bedrock (Nova 2 Lite) | Two jobs: explain the answer in plain Hindi or English, and estimate visibility from a fog report photo. It never makes the leave-or-wait decision | Yes, it is the AI story |
| Amazon Polly | Hindi voice alert for riders, so nobody reads a screen while moving | Nice to have |
| Amazon S3 | Holds fog report photos and voice files for one day, then deletes them | With fog reports |
| Amazon CloudWatch | Logs and errors | Comes free with Lambda |
| AWS SAM | Deploys all of it from one template | Yes |

**Weather data comes from outside AWS.** The live forecast and air quality come from Open-Meteo. Past forecasts for the replay come from its [historical forecast API](https://open-meteo.com/en/docs/historical-forecast-api). Say this in the writeup.

**Skip Cognito and SNS.** Sign-in adds a day of work that judges do not see. Alerts go through Telegram, which you already built for Baraat OS.

## Cameras: what they can and cannot tell you

**A camera cannot see through fog.** A phone on your dashboard sees no further than your own eyes, so it cannot tell you what is 20 km ahead. What it can do is measure the fog where you are right now. For every driver behind you, that spot is “ahead”. So the camera’s value is to people following the same road.

FogAhead uses two sources to tell you what is in front:

| Source | Covers | Strength | Weakness |
| --- | --- | --- | --- |
| Forecast | Every point on the route, at the time you will reach it | Works everywhere, hours ahead | A model, not an observation. It describes an area, not a lane |
| Fog reports from people ahead | Only where someone has just been | A real observation from the last 45 minutes | Only exists where other users are |

When both exist for a stretch, a fresh report wins. A report of dense fog overrides a clear forecast.

### How a fog report works

1. A passenger takes a photo of the road, or a phone fixed on a mount takes one every few minutes while the app is open. The driver never touches the phone while moving.
2. The photo goes to S3. Bedrock (Nova 2 Lite) answers three questions: is this a road, which visibility band does it show, and how sure is it.
3. Only the band, a rough location and the time are kept in DynamoDB, for 45 minutes. The photo is deleted after a day. Faces and number plates are never stored or read.
4. Anyone whose route passes within about 2 km in the next hour sees the report on their map and gets an alert.

### What is out of scope

- **Highway and traffic cameras:** we found no open public feed to use, so leave them as a future partner integration.
- **Detecting cars or animals in fog:** that is driver-assistance technology, not a weekend build, and getting it wrong is dangerous.

### How to demo it without fog in Hyderabad

Use three or four openly licensed photos of foggy roads, listed with their licences in the credits. Show Bedrock’s answer for each, and label it as a sample. Never present it as a live report.

**Build order:** the forecast feature comes first. Fog reports are a Saturday-afternoon extra, built only if the main flow already works.

## Rules

These rules were prototyped in Python and run on the real 30 December data above, with 3 passing tests. The code is small enough for Claude Code to rebuild from this section.

### 1. Points and arrival times

Take the route from Amazon Location Service. Place a point every 5 km. For each point, the arrival time is the departure time plus the route’s travel time to that point.

### 2. Forecast at each point

Fetch hourly visibility, temperature, wind and PM2.5 for all points in one request. Read the value for the hour the traveller arrives. Cache each point for 30 minutes.

### 3. Fog bands

| Visibility | Band |
| --- | --- |
| Under 50 m | Very dense fog |
| 50 to 199 m | Dense fog |
| 200 to 499 m | Moderate fog |
| 500 to 999 m | Light fog |
| 1,000 m and above | Clear |

Show the number next to the band, and the time the forecast was made. These bands are a product choice, not an official scale.

### 4. Fog distance

A stretch between two points counts as foggy if either end is under 200 m. Add up the foggy stretches to get km in dense fog.

### 5. Best time to leave

Try every 30 minutes from now to 3 hours ahead. Pick the time with the least fog distance. On a tie, pick the earliest. Always show the cost: “Leave at 10:00 and you arrive at 11:53, 4 hours later than leaving at 6.”

### 6. Two-wheelers: feels-like cold while riding

Add riding speed to wind speed, then use the standard wind chill formula, which applies only at 10 °C or below with air movement of at least 4.8 km/h:

```latex
T_{wc} = 13.12 + 0.6215\,T - 11.37\,V^{0.16} + 0.3965\,T\,V^{0.16}
```

T is air temperature in °C and V is wind plus riding speed in km/h. On 30 December at 6 AM near Greater Noida, 7.6 °C air felt like 2.5 °C at 40 km/h.

### 7. Two-wheelers: smog on the ride

Add up PM2.5 × minutes along the route, and compare it with the same trip at the other departure times. Show it as “less smog if you leave at 9:30”, never as a health verdict.

### 8. What the rules must never do

- Treat missing data as clear. Missing data is shown as “no forecast”.
- Say a trip is safe. The wording is always about fog expected, not safety.
- Let the AI change the decision. Bedrock only explains what the rules decided.

## Build schedule

A version you could submit exists by Saturday 1 PM. Start a new public repo named `fogahead` tonight, so the commit history begins inside the event.

| When (IST) | Build | Gate before moving on |
| --- | --- | --- |
| Fri, 6 to 9 PM | Rules from the Rules section, a saved Greater Noida to Agra route, the 30 December replay, tests | The replay prints 151 km of fog at 06:00 and 0 km at 10:00 |
| Fri, 9 PM to 1 AM | API and the web page: a route strip coloured by fog band, and a departure-time slider | A stranger can move the slider and see the fog disappear |
| Sat, 9 AM to 1 PM | AWS: deploy with SAM, switch to Amazon Location Service routes and map, host on Amplify | Any two Indian places give a real route and a live forecast. **Submittable** |
| Sat, 1 to 4 PM | Saved commute, morning alert on Telegram, Hindi voice note, Bedrock explainer | Your phone gets an alert for a commute set 10 minutes ahead |
| Sat, 4 to 6 PM | Fog reports, only if everything above works | A sample photo becomes a band on the map |
| Sat, 6 to 9 PM | Security and cost review, three clean runs, a stranger tries it on a phone | They finish without help. **Feature freeze at 9 PM** |
| Sun, 10 AM to 2 PM | Record and edit the video | Under 2:55, plays while signed out |
| Sun, 2 to 6 PM | README, writeup, submit | **Submitted by 6 PM**. The form closes at midnight |

**If you fall behind, cut in this order:** fog reports, then the Hindi voice note, then smog. Never cut the replay, the departure slider or Amazon Location Service.

**Do tonight, before building:** open the Amazon Location Service console in `us-east-1` and calculate one route between two Indian cities. If it fails, you need to know tonight.

## Demo video

Judges score only what the video shows, so every feature you want credit for appears on screen.

| Time | On screen | Say |
| --- | --- | --- |
| 0:00 to 0:15 | A still of a foggy highway, licensed and credited | “Every winter, fog closes North India’s roads in the morning. Weather apps tell you it’s foggy. They don’t tell you where you’ll meet it.” |
| 0:15 to 0:45 | Greater Noida to Agra, replaying 30 December 2025. Leave at 6: the whole strip is red | “This is a real forecast from a real foggy morning. Leave at 6 and you drive 151 km in dense fog.” |
| 0:45 to 1:15 | Slide to 9:00: still red. Slide to 10:00: clear | “Leaving at 9 doesn’t help. The fog clears later in the south, so you drive into it. At 10, none.” |
| 1:15 to 1:35 | Two-wheeler mode on a city commute: feels-like cold and smog by departure time | “At 40 km/h, 7.6 degrees feels like 2.5.” |
| 1:35 to 1:55 | The phone gets the morning alert, and the Hindi voice note plays | Let it play |
| 1:55 to 2:15 | A sample fog photo becomes a band on the map | “A passenger’s photo warns everyone behind them. This is a sample photo.” |
| 2:15 to 2:45 | The architecture drawing, then the console: the route calculator, a Lambda log, DynamoDB, the schedule | “Amazon Location Service plans the route. Plain, tested rules decide. Bedrock only explains.” |
| 2:45 to 2:55 | Today’s live forecast for the same road, then the name and link | “FogAhead. Know where the fog is before you reach it.” |

- Say clearly that the opening is a replay of archived forecasts, and that today’s forecast is live.
- Never call a time “safe” on screen or in the voiceover.
- Check every console shot for account IDs and keys before recording.

## Claude Code prompt

This builds the whole codebase on your laptop first, with no AWS, as you asked for Baraat OS. A second prompt deploys it on Saturday morning.

Unzip `fogahead-starter.zip` from chat into a new `fogahead` folder. It holds this plan as `plan/fogahead-plan.md`, the tested prototype and the 30 December data. Then run `claude --permission-mode auto` in that folder and paste:

```text
/goal Build FogAhead in this folder and prove it works on this laptop. No AWS in this stage. I am away, so never ask me anything. Decide, log the decision in plan/PROGRESS.md and carry on.

READ FIRST: plan/fogahead-plan.md, then prototype/ahead.py and its tests. The Rules section is the spec. If plan/PROGRESS.md exists, resume from it.

BUILD, one phase at a time, running all tests after each:
1. backend/fog/: the rules as pure functions with no network calls. Keep every rule in the Rules section, including missing data shown as "no forecast". Port the prototype tests and add randomised ones.
2. Providers behind small interfaces. RouteProvider: AmazonLocationRoutes (Routes V2 CalculateRoutes, car and scooter modes, written and unit tested with a stub client) and SavedRoutes (reads data/routes/*.json, used locally). ForecastProvider: OpenMeteoLive, OpenMeteoReplay (historical forecast API) and a file version for tests. Use one batched request for all points, a 10 s timeout and a 30 minute cache.
3. Save the real Greater Noida to Agra road geometry in data/routes/. If no route service is reachable, use the five checkpoints in the prototype and label the route "approximate".
4. Lambda handlers and template.yaml for: POST /check (from, to, mode, departure or replay date), GET /health, saved commutes, the morning alert job on EventBridge Scheduler, Telegram webhook, fog report reader (Bedrock, photo in S3 for one day), Hindi voice (Polly). AWS-only parts are written and stub-tested, never called.
5. scripts/local.py: one command on Windows, no Docker. Starts moto[server] with the table and bucket, sets AWS_ENDPOINT_URL and dummy credentials before boto3 loads, serves the handlers over HTTP. No "if local" branches in handlers.
6. web/: React, Vite, TypeScript. A route strip coloured by fog band with times and km, a departure slider in 30 minute steps, the best leave time with its cost, a car or two-wheeler switch, a replay date picker labelled "replay", and data source and time always shown. Status never by colour alone. Works at 375 px.
7. README.md, WRITEUP.md and VIDEO.md from the Demo video section, using only numbers measured here. WRITEUP.md names Claude and Claude Code as AI tools.

NEVER: run sam deploy or any aws command, use my AWS credentials, commit or push, call any time "safe", let Bedrock change a decision, write secrets or personal data to a file, or weaken a test to pass.

WHEN BLOCKED: try 3 different fixes, log it and move on. If you must cut, cut fog reports, then voice, then smog.

DONE when all of this is printed in this conversation:
1. All tests, sam validate --lint, sam build and the web build pass.
2. Over local HTTP, replaying 30 Dec 2025 from Greater Noida to Agra by car gives dense fog at all checkpoints when leaving at 06:00 and 09:00, none at 10:00, and best leave time 10:00. Show the output.
3. The same request with today's live forecast returns a valid answer with its forecast time.
4. A browser test moves the slider and sees the strip change.
5. Screenshots at 375 px and 1440 px, which you opened and judged against the plan, then fixed.
6. plan/PROGRESS.md has an "AWS PENDING" list in the order to run it.
An item counts as done if it is printed as BLOCKED with the error and the 3 attempts. Otherwise stop after 60 turns.
```

When it finishes, send me the AWS PENDING list and I will write the deploy prompt from what was built.

## Risks and fallbacks

| If this happens | Do this |
| --- | --- |
| Amazon Location Service fails for Indian routes on your account | Use the saved route for the demo, say so, and keep Location Service for place search |
| The forecast shows no fog on recording day | Lead with the 30 December replay, labelled as a replay, and show today’s live forecast at the end |
| A judge asks how accurate fog forecasts are | Say it plainly: it is a model forecast for an area, fresh reports override it, and it is decision support, not a guarantee |
| Hourly data makes the answer jump between 9:30 and 10:00 | Say the forecast is hourly. Do not smooth it into false precision |
| Bedrock is blocked or throttled | The rules still give the answer. Show the explanation as plain text from a template |
| You are behind on Saturday | Stop adding. The replay plus the slider is already a complete story |

## Sources

Checked on 18 December 2026.

- [Winter Hacks event page](https://www.wemakedevs.org/aws/winter): sample ideas, judging criteria, deadline
- [Open-Meteo historical forecast API](https://open-meteo.com/en/docs/historical-forecast-api): the 30 December 2025 data, fetched for five points between Greater Noida and Agra
- [Open-Meteo weather models](https://open-meteo.com/): resolution of 1 to 11 km
- [Amazon Location Service: calculate routes](https://docs.aws.amazon.com/location/latest/developerguide/calculate-routes.html): car, scooter and other travel modes
- [Amazon Location Routes V2 Go SDK notes](https://pkg.go.dev/github.com/aws/aws-sdk-go-v2/service/georoutes): scooter mode also covers motorcycles
- [Winter Hacks product strategy report](https://claude.ai/artifact/4kB9RFoGvDpg8RLVF2KraT): the earlier research on fog and winter problems
