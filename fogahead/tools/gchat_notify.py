"""autopilot notify command: posts each autopilot note to a Google Chat space.

Setup (once, on your own computer, not in the project):
  1. Copy this file to %USERPROFILE%\\.autopilot\\gchat_notify.py
  2. Put the space's incoming webhook URL, alone, in %USERPROFILE%\\.autopilot\\gchat-webhook.txt
  3. autopilot config set notify-command "py -3 %USERPROFILE%\\.autopilot\\gchat_notify.py"
  4. autopilot notify test
autopilot runs this with AUTOPILOT_NOTE_FILE naming a JSON file: level, title, lines, developer.
"""
import json, os, pathlib, sys, urllib.request

MARK = {"good": "DONE", "info": "INFO", "warning": "NEEDS LOOK", "error": "FAILED"}

def main() -> int:
    note = json.loads(pathlib.Path(os.environ["AUTOPILOT_NOTE_FILE"]).read_text(encoding="utf-8"))
    url = os.environ.get("GCHAT_WEBHOOK_URL") or \
        (pathlib.Path.home() / ".autopilot" / "gchat-webhook.txt").read_text(encoding="utf-8").strip()
    if not url.startswith("https://chat.googleapis.com/"):
        print("not a Google Chat webhook URL", file=sys.stderr)
        return 2
    head = f"*[{MARK.get(note.get('level'), 'INFO')}] {note.get('title', 'autopilot')}*"
    body = "\n".join(str(x) for x in note.get("lines") or [])
    text = (head + ("\n" + body if body else ""))[:3800]
    req = urllib.request.Request(url, data=json.dumps({"text": text}).encode("utf-8"),
                                 headers={"Content-Type": "application/json; charset=UTF-8"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return 0 if 200 <= r.status < 300 else 1

if __name__ == "__main__":
    sys.exit(main())
