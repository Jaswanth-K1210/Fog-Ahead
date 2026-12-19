# Video: shot list

At most 3 minutes; aim for 2:40. YouTube, public or unlisted, checked in a signed-out browser. Every number below is printed by `scripts/demo_numbers.py`. The video must show AWS in use, so record after the deploy.

| Time | On screen | Say |
| --- | --- | --- |
| 0:00 to 0:15 | A still of a foggy highway, openly licensed and added to CREDITS.md | "Every winter, dense fog covers North India's roads in the morning. A weather app tells you it's foggy. It doesn't tell you where on your road you'll meet it." |
| 0:15 to 0:40 | Website, replay of 30 December 2025, Greater Noida to Agra by car, 06:00: the whole road is red | "This is a replay of a real archived forecast. Leave at 6, and dense fog is expected on all 162 kilometres." |
| 0:40 to 1:10 | Slide to 09:00: still red almost everywhere. Slide to 10:00 | "Leaving at 9 hardly helps: 150 kilometres. The fog clears later further along, so you drive into it. At 10, no dense fog is expected, only a short stretch of moderate fog." |
| 1:10 to 1:30 | Two-wheeler, Noida Sector 18 to Connaught Place, same replay, 06:00, then 09:00 | "On a scooter it's also cold. 9.7 degrees feels like 4.9 while riding. Leave at 9 and the dense fog is gone." |
| 1:30 to 1:50 | Phone: save a commute, connect Telegram, then the alert | "Save your commute, and FogAhead checks it before you leave. One message, in Hindi or English, only when dense fog is expected." |
| 1:50 to 2:05 | The explanation, switched to Hindi | "Amazon Bedrock puts it in plain words. It can't change a number: our code checks every one." |
| 2:05 to 2:30 | The diagram from the README, then the AWS console: the Lambda functions, a log line, the DynamoDB table, the schedule | "Amazon Location Service finds the road. Lambda and plain, tested rules decide. EventBridge Scheduler starts the morning check." |
| 2:30 to 2:40 | Today's live forecast for the same road, then the name and the link | "And this is today, live. FogAhead: know where the fog is before you reach it." |

## Rules

- Say that the opening is a replay. Say that the last shot is live.
- Never say "safe", and do not call the 10:00 road clear: 440 m of visibility is moderate fog.
- **The alert:** a real one comes only on a morning with fog in the forecast. If there is none, show the real "connected" message on the phone and the foggy-morning alert from `scripts/local.py --clock 2025-12-30T06:15`, and say on screen that it is a local replay.
- On AWS the route comes from Amazon Location Service, so distance and times can differ a little from the numbers above. Read them from the screen, and change the words to match.
- Blur or crop account ids, keys, the chat id and the `/start` code.

Left out, because they are not built: fog photos from other travellers, the Hindi voice note, smog on the ride.
