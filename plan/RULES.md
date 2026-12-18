# Rules for every FogAhead session

- Read plan/fogahead-plan.md (the Rules section is the spec) and CONTRACT.md before you change anything.
- No AWS in this job. Never run `aws`, `sam deploy` or anything that uses real AWS credentials. Code for AWS is tested with stubs only.
- Commit and push only when the build prompt says to, and never force-push. Do not change anything in `plan/` except your own `plan/progress/<task id>.md` (and `plan/PROGRESS.md` in tasks T10 and T11).
- This is a Mac. Commands run in `sh`. Use `python3.12`. Check your work with `python3.12 scripts/check.py <part>`. Change `scripts/check.py` only to fix a real bug in it, never to skip or weaken a check, and say so in your progress note.
- Never call a departure time "safe". Say where fog is expected.
- Bedrock only explains. It never changes a number or a decision.
- Missing data is shown as "no forecast", never as clear.
- Never type a number into docs or UI that a command in this repo did not produce.
- Use only openly licensed assets and log them in CREDITS.md. No real personal data.
- At the end of your task, write `plan/progress/<task id>.md`: the task id, what changed, and the real output of your checks.
