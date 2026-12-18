"""autopilot hook: puts the work on GitHub after every finished task, and once more when the job ends.

- The job branch (autopilot/<job id>), which holds T1, T10, T11 and every merged lane, goes to `main`.
  Fast-forward only: if `main` on GitHub has commits that the job branch lacks, nothing is forced and
  the hook fails, so autopilot posts a warning to Google Chat.
- A lane's own work goes to `lane/<lane>` as soon as each of its tasks is done, so it shows on GitHub
  before the lane is merged.
"""
import os, subprocess, sys

def git(*args):
    r = subprocess.run(["git", *args], capture_output=True, text=True)
    print(r.stdout.strip(), r.stderr.strip())
    return r.returncode

job, lane = os.environ.get("AUTOPILOT_JOB", ""), os.environ.get("AUTOPILOT_LANE", "")
if not job:
    sys.exit("AUTOPILOT_JOB is not set: run this only as an autopilot hook")
failed = 0
if lane:
    failed |= git("push", "--force-with-lease", "origin", f"HEAD:refs/heads/lane/{lane}")
failed |= git("push", "origin", f"refs/heads/autopilot/{job}:refs/heads/main")
sys.exit(1 if failed else 0)
