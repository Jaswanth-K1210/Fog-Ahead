import json

from handlers import api


def test_health():
    r = api({"routeKey": "GET /health"}, None)
    assert r["statusCode"] == 200 and json.loads(r["body"]) == {"ok": True}


def test_unknown_route_uses_the_contract_error_shape():
    r = api({"routeKey": "GET /nope"}, None)
    assert r["statusCode"] == 404 and json.loads(r["body"])["error"]["code"] == "not_found"
