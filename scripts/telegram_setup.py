"""Connects the Telegram bot to the deployed API: .venv/bin/python scripts/telegram_setup.py <ApiUrl>

Run it once after `sam deploy`, with your AWS credentials. It asks for the bot token without showing it, makes the
webhook secret, stores both as SecureStrings in SSM Parameter Store and tells Telegram where the webhook is.
Neither value is printed or written to a file.
"""
import argparse
import getpass
import json
import os
import re
import secrets
import sys
import urllib.error
import urllib.request

import boto3
import certifi


def telegram(token, method, **fields):
    request = urllib.request.Request(f"https://api.telegram.org/bot{token}/{method}", json.dumps(fields).encode(),
                                     {"content-type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=20) as answer:
            return json.load(answer)["result"]
    except urllib.error.HTTPError as exc:  # `from None` and no URL: it holds the token
        raise SystemExit(f"Telegram refused {method} with status {exc.code}. Is the token right?") from None
    except OSError:
        raise SystemExit(f"Telegram could not be reached for {method}.") from None


def main(argv=None):
    args = argparse.ArgumentParser(description="Connect the Telegram bot to the deployed API.")
    args.add_argument("api_url", help="the ApiUrl output of sam deploy")
    args.add_argument("--region", default="us-east-1")
    args = args.parse_args(argv)
    if not re.fullmatch(r"https://[A-Za-z0-9.-]+/?", args.api_url):
        raise SystemExit("ApiUrl must look like https://abc123.execute-api.us-east-1.amazonaws.com")
    os.environ.setdefault("SSL_CERT_FILE", certifi.where())
    token = getpass.getpass("Bot token from @BotFather (not shown): ").strip()
    bot = telegram(token, "getMe")["username"]
    secret = secrets.token_urlsafe(32)
    ssm = boto3.client("ssm", region_name=args.region)
    for name, value in (("/fogahead/telegram-token", token), ("/fogahead/telegram-secret", secret)):
        ssm.put_parameter(Name=name, Value=value, Type="SecureString", Overwrite=True)
    telegram(token, "setWebhook", url=args.api_url.rstrip("/") + "/telegram", secret_token=secret, allowed_updates=["message"])
    print(f"Connected @{bot}. Deploy again with TelegramBot={bot} so that the clients can link to it.")


if __name__ == "__main__":
    sys.exit(main())
