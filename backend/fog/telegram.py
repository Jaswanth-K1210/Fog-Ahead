"""Sends messages through the Telegram Bot API, and words them. The bot token is part of the URL, so no error may carry it."""
import json
import urllib.error
import urllib.request


class NotSent(Exception):
    """Telegram refused the message or was not reached: it did not go out."""


class MaybeSent(Exception):
    """The connection broke after the message was handed over: it may have gone out."""


class Telegram:
    def __init__(self, token: str, timeout: float = 10):
        self._url, self._timeout = f"https://api.telegram.org/bot{token}/sendMessage", timeout

    def send(self, chat_id: int, text: str) -> None:
        body = json.dumps({"chat_id": chat_id, "text": text}).encode()
        request = urllib.request.Request(self._url, body, {"content-type": "application/json"})
        # `from None`: the original errors hold the URL
        try:
            with urllib.request.urlopen(request, timeout=self._timeout) as answer:
                answer.read()
        except urllib.error.HTTPError as exc:
            raise NotSent(f"Telegram answered {exc.code}") from None
        except urllib.error.URLError:  # urllib wraps only what fails before the request is out
            raise NotSent("Telegram was not reached") from None
        except Exception:
            raise MaybeSent("no answer from Telegram") from None


def linked(commute: dict) -> str:
    """The answer to /start."""
    trip, leave = f"{commute['from']} - {commute['to']}", commute["leave_time"]
    if commute["language"] == "hi":
        return f"FogAhead जुड़ गया: {trip}, {leave}। जिस दिन रास्ते में घने कोहरे का अनुमान होगा, निकलने से पहले यहाँ संदेश आएगा।"
    return f"FogAhead is connected: {trip}, {leave}. You get a message here before you leave on days when dense fog is expected on the way."


def alert(commute: dict, explanation: str) -> str:
    title = "कोहरे का अनुमान" if commute["language"] == "hi" else "Fog expected"
    return f"{title}: {commute['from']} - {commute['to']}, {commute['leave_time']}\n{explanation}"
