"""Saved commutes in DynamoDB. Items of the one table:

KEY#<sha256 of the client's key> / c_<id>   a commute
CODE#<code> / V1                            which commute a Telegram code belongs to, until it is used
UPDATE#<update_id> / V1                     a Telegram update that linked a chat, kept for a day
ALERT#<commute id>#<date> / V1              the alert of that day went out, kept for two days

The index `by_leave_time` holds only commutes, because only they have `leave_time`.
"""
from __future__ import annotations

import hashlib
import re
import secrets
import time
from datetime import datetime, timedelta
from typing import Any

from boto3.dynamodb.conditions import Key

from .errors import InvalidRequestError, NotFoundError
from .requests import DAYS

MAX_PER_KEY = 10
FIELDS = ("id", "from", "to", "mode", "leave_time", "days", "language", "created_at")
CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # without the look-alikes 0 O 1 I


class Commutes:
    def __init__(self, table: Any, bot: str = ""):
        self.table, self.bot = table, bot

    def _owner(self, key: str) -> str:
        return "KEY#" + hashlib.sha256(key.encode()).hexdigest()

    def _public(self, item: dict) -> dict:
        code = item.get("code")
        return {
            **{f: item[f] for f in FIELDS},
            "telegram": {
                "linked": "chat_id" in item,
                "code": code,
                "url": f"https://t.me/{self.bot}?start={code}" if code and self.bot else None,
            },
        }

    def _items(self, key: str) -> list[dict]:
        found = self.table.query(KeyConditionExpression=Key("pk").eq(self._owner(key)), ConsistentRead=True)["Items"]
        return sorted(found, key=lambda i: i["created_at"])

    def list(self, key: str) -> list[dict]:
        return [self._public(i) for i in self._items(key)]

    def check_room(self, key: str) -> None:
        # ponytail: two saves at the same moment can pass 10; use a counter in the transaction if that ever matters
        if len(self._items(key)) >= MAX_PER_KEY:
            raise InvalidRequestError(f"You can save at most {MAX_PER_KEY} commutes. Delete one first.")

    def add(self, key: str, commute: dict, now: datetime) -> dict:
        code = "".join(secrets.choice(CODE_LETTERS) for _ in range(12))
        item = {"pk": self._owner(key), "id": "c_" + secrets.token_hex(8), **commute,
                "created_at": now.isoformat(), "code": code}
        item["sk"] = item["id"]
        name = self.table.name
        self.table.meta.client.transact_write_items(TransactItems=[
            {"Put": {"TableName": name, "Item": item}},
            {"Put": {"TableName": name, "ConditionExpression": "attribute_not_exists(pk)",
                     "Item": {"pk": f"CODE#{code}", "sk": "V1", "owner": item["pk"], "commute": item["id"]}}},
        ])
        return self._public(item)

    def delete(self, key: str, commute_id: str) -> None:
        old = None
        if re.fullmatch(r"c_[0-9a-f]{16}", commute_id):
            old = self.table.delete_item(Key={"pk": self._owner(key), "sk": commute_id}, ReturnValues="ALL_OLD").get("Attributes")
        if not old:
            raise NotFoundError("No such commute.")
        if "code" in old:
            self.table.delete_item(Key={"pk": f"CODE#{old['code']}", "sk": "V1"})

    def link(self, code: str, chat_id: int, update_id: int) -> dict | None:
        """Links a chat to the commute with this code and returns it. None when the code is unknown or used, or the update was seen.

        One transaction, so a failure half way leaves nothing behind and Telegram's retry can still link.
        """
        found = self.table.get_item(Key={"pk": f"CODE#{code}", "sk": "V1"}, ConsistentRead=True).get("Item")
        if not found:
            return None
        client, name = self.table.meta.client, self.table.name
        try:
            client.transact_write_items(TransactItems=[
                {"Put": {"TableName": name, "ConditionExpression": "attribute_not_exists(pk)",
                         "Item": {"pk": f"UPDATE#{update_id}", "sk": "V1", "ttl": int(time.time()) + 86400}}},
                {"Delete": {"TableName": name, "Key": {"pk": f"CODE#{code}", "sk": "V1"},
                            "ConditionExpression": "attribute_exists(pk)"}},
                {"Update": {"TableName": name, "Key": {"pk": found["owner"], "sk": found["commute"]},
                            "ConditionExpression": "attribute_exists(pk)",
                            "UpdateExpression": "SET chat_id = :chat REMOVE #code",
                            "ExpressionAttributeNames": {"#code": "code"},
                            "ExpressionAttributeValues": {":chat": chat_id}}},
            ])
        except client.exceptions.TransactionCanceledException as exc:
            reasons = {r.get("Code") for r in exc.response.get("CancellationReasons", [])}
            if reasons <= {"None", "ConditionalCheckFailed"}:
                return None
            raise  # a conflict or throttling: Telegram sends it again
        return self.table.get_item(Key={"pk": found["owner"], "sk": found["commute"]}, ConsistentRead=True).get("Item")

    def _alert(self, commute: dict, leaves: datetime) -> dict:
        return {"pk": f"ALERT#{commute['id']}#{leaves:%Y-%m-%d}", "sk": "V1"}

    def alerted(self, commute: dict, leaves: datetime) -> bool:
        return "Item" in self.table.get_item(Key=self._alert(commute, leaves), ConsistentRead=True)

    def claim_alert(self, commute: dict, leaves: datetime) -> bool:
        """True for exactly one caller per commute and day: that one sends the alert."""
        try:
            self.table.put_item(Item={**self._alert(commute, leaves), "ttl": int(leaves.timestamp()) + 2 * 86400},
                                ConditionExpression="attribute_not_exists(pk)")
        except self.table.meta.client.exceptions.ConditionalCheckFailedException:
            return False
        return True

    def release_alert(self, commute: dict, leaves: datetime) -> None:
        """The alert did not go out, so the next run may try again."""
        self.table.delete_item(Key=self._alert(commute, leaves))

    def due(self, now: datetime, first: int = 40, last: int = 50) -> list[tuple[dict, datetime]]:
        """(commute item, when it leaves) for every commute leaving `first` to `last` minutes from now (IST)."""
        out = []
        for minute in range(first, last + 1):
            leaves = now.replace(second=0, microsecond=0) + timedelta(minutes=minute)
            query: dict[str, Any] = {"IndexName": "by_leave_time", "KeyConditionExpression": Key("leave_time").eq(f"{leaves:%H:%M}")}
            while True:
                page = self.table.query(**query)
                out += [(i, leaves) for i in page["Items"] if DAYS[leaves.weekday()] in i["days"]]
                if "LastEvaluatedKey" not in page:
                    break
                query["ExclusiveStartKey"] = page["LastEvaluatedKey"]
        return out
