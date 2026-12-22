import hmac

from fastapi import HTTPException, Request

from app import settings


def require_token(request: Request) -> None:
    """Only the Express backend may call this service."""
    expected = settings.api_token()
    scheme, _, token = request.headers.get("Authorization", "").partition(" ")
    # An unset API_TOKEN must reject everyone rather than match an empty token.
    if not expected or scheme != "Bearer" or not hmac.compare_digest(token.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="Unauthorized")
