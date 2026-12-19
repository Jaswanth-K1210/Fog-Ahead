"""Daily limits on the calls that cost money or use up a free quota. The public link has no sign-in, so this is what
bounds the bill when somebody abuses it. Item of the one table: SPENT#<what>#<date> / V1, kept for two days."""
from datetime import datetime
from typing import Any

from .errors import BusyError


def spend(table: Any, what: str, limit: int, now: datetime) -> None:
    """Counts one use of `what` today (IST). Raises BusyError when today's `limit` is used up."""
    try:
        table.update_item(
            Key={"pk": f"SPENT#{what}#{now:%Y-%m-%d}", "sk": "V1"},
            UpdateExpression="ADD used :one SET #ttl = :ttl",
            ConditionExpression="attribute_not_exists(used) OR used < :limit",
            ExpressionAttributeNames={"#ttl": "ttl"},
            ExpressionAttributeValues={":one": 1, ":limit": limit, ":ttl": int(now.timestamp()) + 2 * 86400},
        )
    except table.meta.client.exceptions.ConditionalCheckFailedException:
        raise BusyError("FogAhead has used up its checks for today. Please try again tomorrow.") from None
