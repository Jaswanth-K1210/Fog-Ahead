# FogAhead: know where the fog is before you reach it

## The problem

On winter mornings, dense fog covers roads across North India. A weather app tells you that it is foggy at home now. It does not tell you which part of your road will be in fog when you get there, or whether leaving later helps.

Sometimes it hardly does. On the archived forecast of 30 December 2025, a car that leaves Greater Noida for Agra at 06:00 has dense fog on all 162.2 km. Leaving at 09:00 still meets 150 km of it, because the fog clears later further along. Leaving at 10:00 meets none.

## What we built

You enter a trip. FogAhead places a point every 5 km on the road, works out when you reach each one, and reads the forecast for that place and hour. It repeats this for later departures, every 30 minutes, and shows the one with the least dense fog and how much later you arrive.

- **Website and one app for Android and iOS**, with the road coloured by fog and a slider for the departure time. Colour is never the only sign: each stretch has an icon and words.
- **Two-wheelers** also see the feels-like cold at riding speed. On the same morning, from Noida Sector 18 to Connaught Place at 06:00, air of 9.7 °C feels like 4.9 °C.
- **Saved commutes.** About 45 minutes before you leave, the same check runs by itself. If dense fog is expected, you get one Telegram message, in English or Hindi.
- **A plain explanation** in English or Hindi.

## Where AWS fits

- **Amazon Location Service** finds the places and the road, with travel times for cars and scooters. Without them there is no arrival time at each point.
- **AWS Lambda** and **Amazon API Gateway** run the API.
- **Amazon EventBridge Scheduler** starts the alert job every 5 minutes, and **Amazon DynamoDB** makes sure that each alert goes out once a day. It also holds the commutes, the forecast cache and the daily limits.
- **Amazon Bedrock** (Nova 2 Lite) words the explanation. It gets only the numbers of the result, never what a user typed. Our code refuses its text if it has a number that is not in the result, leaves out the fog distance, or calls a trip safe. Then a fixed sentence is shown.
- **AWS Amplify Hosting** serves the website, **Parameter Store** holds the Telegram secrets, **CloudWatch Logs** the logs, and **AWS SAM** deploys the backend from one template.

## What is live and what is a replay

The live check uses today's forecast. The opening example is a **replay of the archived forecast of 30 December 2025**, and is labelled as one on every screen. Forecasts come from Open-Meteo, outside AWS.

## Limits we know

- It is a forecast for an area, not a measurement of the road. FogAhead never calls a trip safe, and shows missing data as "no forecast".
- The forecast is hourly, so the answer can change a lot between two departures.
- No alert is not a promise of a clear road.

## What we learned

- Our first version used straight lines between five places, and said 151 km. With the real road the trip is longer and slower, and the answer for 09:00 changed from all of the route to 150 of 162.2 km.
- Letting the model word a result is easy. Making sure that it cannot change the result took more code than the call itself.

## AI tools we used

Claude and Claude Code (planning, code, tests, documents), run in part through the autopilot tool. Amazon Nova 2 Lite is part of the product.

<!-- TEAM: before you submit, check the plan's fallback agent "agy" in the autopilot logs. If it did any session, name that tool here. -->
