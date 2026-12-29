import hashlib
import logging
from time import time
from typing import Any

import httpx
from fastapi import HTTPException, status
from jose import jwt
from jose.exceptions import JOSEError

from app.core.config import settings

logger = logging.getLogger(__name__)

APPLE_ISSUER = "https://appleid.apple.com"
_TIMEOUT_SECONDS = 5.0


async def verify_apple_identity_token(identity_token: str, nonce: str) -> dict[str, Any]:
    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT_SECONDS) as client:
            response = await client.get(f"{APPLE_ISSUER}/auth/keys")
            response.raise_for_status()
            public_keys = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not verify Apple token",
        ) from exc

    try:
        claims = jwt.decode(
            identity_token,
            public_keys,
            algorithms=["RS256"],
            audience=settings.ios_bundle_id,
            issuer=APPLE_ISSUER,
            options={
                "require_aud": True,
                "require_exp": True,
                "require_sub": True,
                "verify_at_hash": False,
                "leeway": 10,
            },
        )
    except JOSEError as exc:
        raise _invalid_token() from exc

    # The app sends the raw nonce; Apple signs the SHA-256 it received.
    if claims.get("nonce") != hashlib.sha256(nonce.encode()).hexdigest():
        raise _invalid_token()
    return claims


async def exchange_apple_authorization_code(code: str | None) -> str | None:
    """Returns the refresh token that account deletion needs to revoke access.

    Best effort: codes work once, so a retried login has none left to exchange.
    """
    if not code:
        return None
    body = await _post_to_apple("/auth/token", grant_type="authorization_code", code=code)
    return body.get("refresh_token") if body else None


async def revoke_apple_access(refresh_token: str) -> None:
    await _post_to_apple("/auth/revoke", token=refresh_token, token_type_hint="refresh_token")


async def _post_to_apple(path: str, **form: str) -> dict[str, Any] | None:
    if not (
        settings.apple_team_id
        and settings.apple_sign_in_key_id
        and settings.apple_sign_in_private_key
    ):
        logger.error("Apple sign-in key is not configured: skipped %s", path)
        return None
    try:
        form |= {"client_id": settings.ios_bundle_id, "client_secret": _client_secret()}
        async with httpx.AsyncClient(timeout=_TIMEOUT_SECONDS) as client:
            response = await client.post(f"{APPLE_ISSUER}{path}", data=form)
            response.raise_for_status()
            return response.json() if response.content else {}
    except (httpx.HTTPError, JOSEError, ValueError) as exc:
        logger.warning("Apple request %s failed: %s", path, exc)
        return None


def _client_secret() -> str:
    now = int(time())
    return jwt.encode(
        {
            "iss": settings.apple_team_id,
            "iat": now,
            "exp": now + 300,
            "aud": APPLE_ISSUER,
            "sub": settings.ios_bundle_id,
        },
        (settings.apple_sign_in_private_key or "").replace("\\n", "\n").strip(),
        algorithm="ES256",
        headers={"kid": settings.apple_sign_in_key_id},
    )


def _invalid_token() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid Apple token"
    )
