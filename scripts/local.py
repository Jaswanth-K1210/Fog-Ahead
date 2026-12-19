"""The whole backend on this laptop, without Docker and without AWS: .venv/bin/python scripts/local.py

Starts a fake AWS (moto) on 127.0.0.1, creates the table of template.yaml in it, serves the Lambda handlers on
http://127.0.0.1:8787 and runs the alert job every minute. The data is gone when it stops. Routes come from
data/routes/, forecasts from Open-Meteo over the internet. Telegram and Bedrock are fakes that print to the log.

--clock 2025-12-30T06:15 stops the clock there and gives every "live" check the archived forecast of that day, so that
the morning alert can be shown on a day without fog. Its answers say that they are a replay. A phone needs --host 0.0.0.0 and this laptop's address.
"""
import argparse
import logging
import os
import pathlib
import json
import re
import secrets
import socket
import subprocess
import sys
import threading
import traceback
import uuid
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit

ROOT = pathlib.Path(__file__).resolve().parent.parent
VENV = ROOT / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
LOCAL_ORIGIN = re.compile(r"http://(localhost|127\.0\.0\.1)(:\d+)?")
MAX_BODY = 10 * 1024 * 1024  # API Gateway's own limit


def fake_aws():
    """Starts moto and points boto3 at it. Must run before boto3 is imported."""
    if "boto3" in sys.modules:
        raise RuntimeError("boto3 was loaded before the fake AWS was set up")
    import certifi
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    for name in [n for n in os.environ if n.startswith("AWS_")]:
        del os.environ[name]  # so that no real profile, key or endpoint can be used
    os.environ.update(
        AWS_ENDPOINT_URL=f"http://127.0.0.1:{port}", AWS_DEFAULT_REGION="us-east-1", AWS_REGION="us-east-1",
        AWS_ACCESS_KEY_ID="local", AWS_SECRET_ACCESS_KEY="local", AWS_EC2_METADATA_DISABLED="true",
        AWS_CONFIG_FILE=os.devnull, AWS_SHARED_CREDENTIALS_FILE=os.devnull,
        # Windows can keep an expired certificate that Python then trusts first; this list is the one requests uses
        SSL_CERT_FILE=certifi.where(),
        TABLE_NAME="fogahead-local", TELEGRAM_SECRET_PARAM="/fogahead/telegram-secret", TELEGRAM_BOT="",
    )
    from moto.server import ThreadedMotoServer
    logging.getLogger("werkzeug").setLevel(logging.ERROR)  # one line per fake AWS call would bury the handlers' log
    server = ThreadedMotoServer(ip_address="127.0.0.1", port=port, verbose=False)
    server.start()
    return server


def template():
    import yaml

    class Loader(yaml.SafeLoader):
        """Reads !Ref and friends as None; nothing here needs their values."""

    Loader.add_multi_constructor("!", lambda loader, tag, node: None)
    return yaml.load((ROOT / "template.yaml").read_text(), Loader)


def create_resources(telegram_secret):
    import boto3
    table = dict(template()["Resources"]["Table"]["Properties"])
    ttl = table.pop("TimeToLiveSpecification")
    db = boto3.client("dynamodb")
    db.create_table(TableName=os.environ["TABLE_NAME"], **table)
    db.update_time_to_live(TableName=os.environ["TABLE_NAME"], TimeToLiveSpecification=ttl)
    boto3.client("ssm").put_parameter(Name=os.environ["TELEGRAM_SECRET_PARAM"], Value=telegram_secret, Type="SecureString")


class FakeTelegram:
    def send(self, chat_id, text):
        print(f"[fake Telegram] to chat {chat_id}: {text}", flush=True)


class FakeBedrock:
    """Answers like Converse, with a sentence that says it is a fake."""

    def converse(self, **request):
        facts = json.loads(request["messages"][0]["content"][0]["text"])
        best = facts["best_leave"]
        text = (f"[Local fake of Bedrock] Leaving at {facts['depart']}: dense fog on {facts['fog_km']} km, no forecast for "
                f"{facts['unknown_km']} km" + (f"; least fog when leaving at {best['depart']}." if best else "."))
        print(f"[fake Bedrock] {request['modelId']} got {json.dumps(facts)}", flush=True)
        return {"stopReason": "end_turn", "output": {"message": {"role": "assistant", "content": [{"text": text}]}}}


def load_handlers():
    """The Lambda module, with stand-ins for what moto does not have: saved routes, fake Telegram, fake Bedrock."""
    sys.path.insert(0, str(ROOT / "backend"))
    import handlers
    from fog.routes import SavedRoutes
    saved = SavedRoutes()
    handlers.route_provider = lambda: saved
    fake_telegram, fake_bedrock = FakeTelegram(), FakeBedrock()
    handlers.telegram, handlers.bedrock = lambda: fake_telegram, lambda: fake_bedrock
    # built here once, because creating boto3 clients from several threads is not safe
    handlers.commutes(), handlers.forecast_provider(True), handlers.forecast_provider(False), handlers.telegram_secret()
    return handlers


def stop_clock(handlers, when):
    """Every check happens at `when`, with the archived forecast of that day."""
    archive = handlers.forecast_provider(True)

    class Archive:
        def forecast(self, points, *, replay_date=None):
            return archive.forecast(points, replay_date=replay_date or when.date())
    provider = Archive()
    handlers.now, handlers.forecast_provider = lambda: when, lambda replay: provider


def match(routes, method, path):
    """(routeKey, pathParameters), as API Gateway finds them."""
    for key in routes:
        verb, pattern = key.split(" ")
        found = re.fullmatch(re.sub(r"\{(\w+)\}", r"(?P<\1>[^/]+)", pattern), path)
        if verb == method and found:
            return key, {k: unquote(v) for k, v in found.groupdict().items()}
    return "$default", {}


def gateway(handlers):
    """The part of API Gateway that the clients need: events of payload format 2.0, and CORS."""

    class Gateway(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        timeout = 60

        def log_message(self, *args):
            pass  # the handlers write their own log

        def answer(self, status, headers=None, body=b""):
            self.send_response(status)
            origin = self.headers.get("Origin", "")
            if LOCAL_ORIGIN.fullmatch(origin):
                self.send_header("access-control-allow-origin", origin)
                self.send_header("vary", "origin")
                if self.command == "OPTIONS":
                    self.send_header("access-control-allow-methods", "GET, POST, DELETE")
                    self.send_header("access-control-allow-headers", "content-type, x-fogahead-key")
            for name, value in (headers or {}).items():
                self.send_header(name, value)
            if status != 204:
                self.send_header("content-length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_OPTIONS(self):
            self.answer(204)

        def handle_any(self):
            length = self.headers.get("Content-Length", "0")
            if not length.isdecimal() or int(length) > MAX_BODY or self.headers.get("Transfer-Encoding"):
                self.close_connection = True
                return self.answer(413, {"content-type": "application/json"}, b'{"message":"Request Too Long"}')
            body = self.rfile.read(int(length))
            path = urlsplit(self.path).path
            route, params = match(handlers.ROUTES, self.command, path)
            event = {
                "version": "2.0", "routeKey": route, "rawPath": path, "pathParameters": params,
                "headers": {k.lower(): v for k, v in self.headers.items()},
                "body": body.decode("utf-8", "replace"), "isBase64Encoded": False,
                "requestContext": {"requestId": uuid.uuid4().hex, "http": {"method": self.command, "path": path}},
            }
            got = handlers.api(event, None)
            self.answer(got["statusCode"], got.get("headers"), got.get("body", "").encode())

        do_GET = do_POST = do_DELETE = do_PUT = do_PATCH = handle_any

    return Gateway


def alert_loop(handlers, stop, every=60):
    while True:
        try:
            handlers.alerts({}, None)
        except Exception:
            traceback.print_exc()  # like Lambda: this run failed, the next one still comes
        if stop.wait(every):
            return


def main():
    args = argparse.ArgumentParser(description="FogAhead backend on this laptop, with a fake AWS.")
    args.add_argument("--host", default="127.0.0.1")
    args.add_argument("--port", type=int, default=8787)
    args.add_argument("--clock", type=datetime.fromisoformat, metavar="2025-12-30T06:15", help="a past time in IST")
    args = args.parse_args()
    sys.stdout.reconfigure(errors="backslashreplace")  # a Windows console may not know Hindi letters

    aws = fake_aws()
    stop = threading.Event()
    try:
        create_resources(os.environ.get("FOGAHEAD_TELEGRAM_SECRET") or secrets.token_urlsafe(24))
        handlers = load_handlers()
        if args.clock:
            from fog.rules import IST
            stop_clock(handlers, args.clock.replace(tzinfo=IST))
            print(f"REPLAY: the clock stands at {args.clock:%d %B %Y, %H:%M} IST, with the archived forecast of that day.", flush=True)
        server = ThreadingHTTPServer((args.host, args.port), gateway(handlers))
        threading.Thread(target=alert_loop, args=(handlers, stop), daemon=True).start()
        print(f"FogAhead API on http://{args.host}:{server.server_port} (fake AWS at {os.environ['AWS_ENDPOINT_URL']}). "
              "Ctrl+C stops it.", flush=True)
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        stop.set()
        aws.stop()


if __name__ == "__main__":
    # one command: `python3.12 scripts/local.py` also works, as long as scripts/check.py has made .venv
    if VENV.exists() and pathlib.Path(sys.prefix) != ROOT / ".venv":
        command = [str(VENV), __file__, *sys.argv[1:]]
        if os.name == "nt":  # execv there splits paths with spaces and returns to the shell at once
            try:
                sys.exit(subprocess.run(command).returncode)
            except KeyboardInterrupt:
                sys.exit(0)
        os.execv(VENV, command)
    import signal
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    main()
