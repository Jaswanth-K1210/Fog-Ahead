"""Lambda entry point for the HTTP API (payload format 2.0), routed on routeKey. See CONTRACT.md."""
import json


def reply(status: int, body: dict) -> dict:
    return {"statusCode": status, "headers": {"content-type": "application/json"}, "body": json.dumps(body)}


def api(event: dict, context) -> dict:
    if event.get("routeKey") == "GET /health":
        return reply(200, {"ok": True})
    return reply(404, {"error": {"code": "not_found", "message": "No such endpoint."}})
