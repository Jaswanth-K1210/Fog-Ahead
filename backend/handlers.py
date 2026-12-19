"""Lambda entry points: `api` for the HTTP API (payload format 2.0, routed on routeKey) and `alerts` for the
schedule. See CONTRACT.md. The functions marked @cache build the AWS clients; scripts/local.py and the tests
replace `route_provider`, `forecast_provider`, `telegram` and `bedrock`."""
import hmac
import json
import os
import re
import time
import traceback
from datetime import datetime
from functools import cache

import boto3
from botocore.config import Config

from fog import explain, requests
from fog.budget import spend
from fog.commutes import Commutes
from fog.errors import FogAheadError, ForbiddenError, InvalidRequestError, KeyRequiredError, NotFoundError, RouteNotFoundError
from fog.forecast import DynamoForecastCache, OpenMeteoLive, OpenMeteoReplay
from fog.routes import AmazonLocationRoutes
from fog.rules import IST, check as check_rules, place_points
from fog.telegram import NotSent, Telegram, alert as alert_text, linked as linked_text


MAX_ROUTE_KM = 1000  # a point every 5 km costs weather quota, and nobody commutes further


def now() -> datetime:
    return datetime.now(IST).replace(microsecond=0)


@cache
def table():
    return boto3.resource("dynamodb").Table(os.environ["TABLE_NAME"])


@cache
def commutes() -> Commutes:
    return Commutes(table(), os.environ.get("TELEGRAM_BOT", ""))


@cache
def route_provider():
    return AmazonLocationRoutes()


@cache
def forecast_provider(replay: bool):
    return (OpenMeteoReplay if replay else OpenMeteoLive)(cache=DynamoForecastCache(table=table()))


def parameter(name: str) -> str:
    return boto3.client("ssm").get_parameter(Name=name, WithDecryption=True)["Parameter"]["Value"]


@cache
def telegram_secret() -> str:
    return parameter(os.environ["TELEGRAM_SECRET_PARAM"])


@cache
def telegram() -> Telegram:
    return Telegram(parameter(os.environ["TELEGRAM_TOKEN_PARAM"]))


@cache
def bedrock():
    # one short try: the template is ready when it fails
    return boto3.client("bedrock-runtime", config=Config(connect_timeout=2, read_timeout=10, retries={"total_max_attempts": 1}))


def log(**fields) -> None:
    """One JSON line. Never pass a place, key, chat id, code, body or exception message: they are personal data."""
    print(json.dumps(fields), flush=True)


def fault(exc: BaseException) -> dict:
    """What went wrong, without the message, which can quote what a person typed."""
    cause = exc.__cause__ or exc
    code = getattr(cause, "response", None)
    return {
        "exception": type(cause).__name__,
        "aws_code": code.get("Error", {}).get("Code") if isinstance(code, dict) else None,
        "at": [f"{os.path.basename(f.filename)}:{f.lineno}" for f in traceback.extract_tb(cause.__traceback__)[-5:]],
    }


def allow(what: str) -> None:
    """Counts one paid call against its daily limit in template.yaml. The defaults are for local runs."""
    spend(table(), what, int(os.environ.get(f"DAILY_{what.upper()}") or 1000), now())


def find_route(trip: dict):
    """(route, points) of a trip."""
    route = route_provider().route(trip["from"], trip["to"], trip["mode"])
    try:
        points = place_points(route.line)
    except ValueError as exc:
        raise RouteNotFoundError("No road route found between these places.") from exc
    if points[-1]["km"] > MAX_ROUTE_KM:
        raise InvalidRequestError(f"Choose a trip of at most {MAX_ROUTE_KM:,} km.")
    return route, points


def run_check(trip: dict) -> dict:
    """The full /check answer for a trip from requests.check."""
    route, points = find_route(trip)
    day = trip["replay_date"]
    forecast = forecast_provider(day is not None).forecast(points, replay_date=day)
    return {
        "route": {"name": route.name, "km": points[-1]["km"], "approximate": route.approximate, "source": route.source},
        **check_rules(points, forecast.hourly, trip["mode"], trip["depart"], trip["window_hours"]),
        "forecast": {"source": forecast.source, "made_at": forecast.made_at, "replay": forecast.replay},
    }


def header(event: dict, name: str) -> str:
    return (event.get("headers") or {}).get(name) or ""


def client_key(event: dict) -> str:
    key = header(event, "x-fogahead-key")
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,128}", key):
        raise KeyRequiredError("This needs the key of your device.")
    return key


def get_health(event):
    return 200, {"ok": True}


def post_check(event):
    trip = requests.check(requests.body(event), now())
    allow("checks")
    return 200, run_check(trip)


def post_commutes(event):
    key = client_key(event)
    commute = requests.commute(requests.body(event))
    commutes().check_room(key)
    allow("checks")
    find_route(commute)  # refuses places and trips we cannot check later
    return 201, commutes().add(key, commute, now())


def get_commutes(event):
    return 200, {"commutes": commutes().list(client_key(event))}


def delete_commute(event):
    commutes().delete(client_key(event), (event.get("pathParameters") or {}).get("id", ""))
    return 204, None


def post_explain(event):
    facts, language = requests.explain(requests.body(event))
    try:
        allow("explanations")
        text, source = explain.bedrock(bedrock(), facts, language), "bedrock"
    except Exception as exc:  # whatever went wrong, the rules' answer still gets its sentence
        text, source = explain.template(facts, language), "template"
        why = {"refused": str(exc)} if isinstance(exc, explain.Refused) else fault(exc)
        log(level="WARNING", job="explain", source=source, **why)
    return 200, {"text": text, "language": language, "source": source}


def post_telegram(event):
    sent = header(event, "x-telegram-bot-api-secret-token")
    if not sent or not hmac.compare_digest(sent.encode(), telegram_secret().encode()):
        raise ForbiddenError("Wrong secret.")
    update = requests.body(event)
    message = update.get("message")
    message = message if isinstance(message, dict) else {}
    chat = message.get("chat")
    chat_id = chat.get("id") if isinstance(chat, dict) else None
    text = message.get("text")
    start = re.fullmatch(r"/start(?:@\w+)? +([A-Z0-9]{12})\s*", text) if isinstance(text, str) else None
    if start and type(chat_id) is int and type(update.get("update_id")) is int:
        commute = commutes().link(start[1], chat_id, update["update_id"])
        if commute:
            try:
                telegram().send(chat_id, linked_text(commute))
            except Exception as exc:  # the chat is linked; an error here would only make Telegram repeat a used code
                log(level="WARNING", job="telegram_reply", **fault(exc))
    return 200, {"ok": True}


ROUTES = {
    "GET /health": get_health,
    "POST /check": post_check,
    "POST /commutes": post_commutes,
    "GET /commutes": get_commutes,
    "DELETE /commutes/{id}": delete_commute,
    "POST /explain": post_explain,
    "POST /telegram": post_telegram,
}


def api(event: dict, context) -> dict:
    started = time.monotonic()
    route = event.get("routeKey")
    extra = {}
    try:
        if route not in ROUTES:
            route = "unknown"  # the path itself could hold anything
            raise NotFoundError("No such endpoint.")
        status, body = ROUTES[route](event)
    except FogAheadError as exc:
        status, body = exc.status, {"error": {"code": exc.code, "message": exc.message}}
        extra = {"error": exc.code, **(fault(exc) if status >= 500 else {})}
    except Exception as exc:
        status, body = 500, {"error": {"code": "internal", "message": "Something went wrong on our side."}}
        extra = {"error": "internal", **fault(exc)}
    log(level="ERROR" if status >= 500 else "INFO", request_id=(event.get("requestContext") or {}).get("requestId"),
        route=route, status=status, ms=round((time.monotonic() - started) * 1000), **extra)
    if body is None:
        return {"statusCode": status}
    return {"statusCode": status, "headers": {"content-type": "application/json", "cache-control": "no-store"},
            "body": json.dumps(body, ensure_ascii=False)}


def send_alert(commute: dict, leaves: datetime) -> bool:
    """Checks one commute and sends its alert when dense fog is expected. True when a message went out."""
    if "chat_id" not in commute or commutes().alerted(commute, leaves):
        return False
    trip = {f: commute[f] for f in ("from", "to", "mode")}
    allow("alerts")
    result = run_check({**trip, "depart": leaves, "replay_date": None, "window_hours": 3})
    if not result["fog_km"] or not commutes().claim_alert(commute, leaves):
        return False
    try:
        # the template, not Bedrock: an alert must not wait for a model or differ from the rules
        facts, language = requests.explain({"result": result, "language": commute["language"]})
        telegram().send(int(commute["chat_id"]), alert_text(commute, explain.template(facts, language)))
    except NotSent:
        commutes().release_alert(commute, leaves)
        raise
    return True


def alerts(event: dict, context) -> dict:
    """The morning alert job, every 5 minutes. A commute is due in two or three runs, so a failed one is tried again."""
    # ponytail: one after the other, inside the 120 s of the function; fan out over SQS when there are many commutes
    due, sent, failed = commutes().due(now()), 0, 0
    for commute, leaves in due:
        try:
            sent += send_alert(commute, leaves)
        except Exception as exc:  # one broken commute must not stop the others
            failed += 1
            log(level="ERROR", job="alerts", **fault(exc))
    counts = {"due": len(due), "sent": sent, "failed": failed}
    log(level="ERROR" if failed else "INFO", job="alerts", **counts)
    return counts
