"""Domain errors mapped to CONTRACT.md HTTP status codes and error codes."""


class FogAheadError(Exception):
    status: int = 500
    code: str = "internal"

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


class InvalidRequestError(FogAheadError):
    status = 400
    code = "invalid_request"


class PlaceNotFoundError(FogAheadError):
    status = 404
    code = "place_not_found"


class RouteNotFoundError(FogAheadError):
    status = 404
    code = "route_not_found"


class UpstreamError(FogAheadError):
    status = 502
    code = "upstream"


class KeyRequiredError(FogAheadError):
    status = 401
    code = "key_required"


class ForbiddenError(FogAheadError):
    status = 403
    code = "forbidden"


class NotFoundError(FogAheadError):
    status = 404
    code = "not_found"


class BusyError(FogAheadError):
    status = 429
    code = "busy"


class TooLargeError(FogAheadError):
    status = 413
    code = "too_large"
