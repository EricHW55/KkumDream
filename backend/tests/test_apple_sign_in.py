from datetime import UTC, datetime
from functools import partial
from hashlib import sha256
from time import time
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from urllib.parse import parse_qs
from uuid import uuid4

import httpx
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from fastapi import HTTPException
from jose import jwk, jwt

from app.api.routes import auth
from app.core.config import settings
from app.models.user import User
from app.schemas.user import AppleLoginRequest
from app.services import apple_auth_service
from app.services.user_service import delete_user_account

NONCE = "raw-nonce"


def _pem(key) -> str:
    return key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    ).decode()


APPLE_KEY = _pem(rsa.generate_private_key(public_exponent=65537, key_size=2048))
OTHER_KEY = _pem(rsa.generate_private_key(public_exponent=65537, key_size=2048))
OUR_KEY = _pem(ec.generate_private_key(ec.SECP256R1()))


def _identity_token(key: str = APPLE_KEY, **overrides) -> str:
    claims = {
        "iss": "https://appleid.apple.com",
        "aud": settings.ios_bundle_id,
        "sub": "001.apple-user",
        "exp": int(time()) + 600,
        "email": "hidden@privaterelay.appleid.com",
        "nonce": sha256(NONCE.encode()).hexdigest(),
        "at_hash": "ignored",
    } | overrides
    return jwt.encode(claims, key, algorithm="RS256", headers={"kid": "K1"})


@pytest.fixture
def apple(monkeypatch):
    """A stand-in for appleid.apple.com that records what we send it."""
    server = SimpleNamespace(requests={}, status={})

    def handle(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        form = parse_qs(request.content.decode())
        server.requests[path] = {name: values[0] for name, values in form.items()}
        body = {
            "/auth/keys": {
                "keys": [jwk.construct(APPLE_KEY, "RS256").public_key().to_dict() | {"kid": "K1"}]
            },
            "/auth/token": {"refresh_token": "refresh-1"},
        }.get(path, {})
        return httpx.Response(server.status.get(path, 200), json=body)

    monkeypatch.setattr(
        apple_auth_service.httpx,
        "AsyncClient",
        partial(httpx.AsyncClient, transport=httpx.MockTransport(handle)),
    )
    monkeypatch.setattr(settings, "apple_team_id", "TEAM123456")
    monkeypatch.setattr(settings, "apple_sign_in_key_id", "KEY1234567")
    monkeypatch.setattr(settings, "apple_sign_in_private_key", OUR_KEY.replace("\n", "\\n"))
    return server


def _session(existing: User | None = None) -> AsyncMock:
    async def refresh(user: User) -> None:
        user.id = user.id or uuid4()
        user.created_at = user.created_at or datetime.now(UTC)

    session = AsyncMock()
    session.add = Mock()
    session.scalar.return_value = existing
    session.scalars.return_value = Mock(all=lambda: [])
    session.refresh.side_effect = refresh
    return session


def _login(session: AsyncMock, token: str | None = None, **overrides):
    payload = {
        "identity_token": token or _identity_token(),
        "authorization_code": "code-1",
        "nonce": NONCE,
        "full_name": "달님",
    } | overrides
    return auth.apple_login(AppleLoginRequest(**payload), session)


async def test_first_sign_in_creates_an_apple_account(apple):
    session = _session()

    result = await _login(session)

    assert result.access_token
    assert (result.user.provider, result.user.nickname) == ("apple", "달님")
    assert session.add.call_args.args[0].provider_user_id == "001.apple-user"


async def test_a_hidden_email_never_becomes_the_public_nickname(apple):
    result = await _login(_session(), full_name=None)

    assert "@" not in result.user.nickname


async def test_a_later_sign_in_without_email_keeps_the_stored_profile(apple):
    existing = User(
        nickname="내 별명", email="a@b.c", provider="apple", provider_user_id="001.apple-user"
    )

    result = await _login(_session(existing), _identity_token(email=None), full_name=None)

    assert (result.user.nickname, result.user.email) == ("내 별명", "a@b.c")


@pytest.mark.parametrize(
    "token",
    [
        _identity_token(aud="com.someone.else"),
        _identity_token(iss="https://evil.example"),
        _identity_token(exp=int(time()) - 60),
        _identity_token(nonce="replayed"),
        _identity_token(key=OTHER_KEY),
        "not.a.token-at-all-really",
    ],
    ids=["audience", "issuer", "expired", "nonce", "signature", "garbage"],
)
async def test_untrusted_identity_tokens_are_rejected(apple, token):
    session = _session()

    with pytest.raises(HTTPException) as error:
        await _login(session, token)

    assert error.value.status_code == 401
    session.add.assert_not_called()


async def test_apple_outage_is_reported_as_temporary(apple):
    apple.status["/auth/keys"] = 500

    with pytest.raises(HTTPException) as error:
        await _login(_session())

    assert error.value.status_code == 503


async def test_sign_in_keeps_the_token_needed_to_revoke_access(apple):
    session = _session()

    await _login(session)

    assert session.add.call_args.args[0].apple_refresh_token == "refresh-1"
    sent = apple.requests["/auth/token"]
    assert (sent["code"], sent["grant_type"]) == ("code-1", "authorization_code")
    assert sent["client_id"] == settings.ios_bundle_id
    secret = sent["client_secret"]
    assert jwt.get_unverified_header(secret)["kid"] == "KEY1234567"
    public_key = jwk.construct(OUR_KEY, "ES256").public_key().to_dict()
    claims = jwt.decode(
        secret, public_key, algorithms=["ES256"], audience="https://appleid.apple.com"
    )
    assert (claims["iss"], claims["sub"]) == ("TEAM123456", settings.ios_bundle_id)


@pytest.mark.parametrize("problem", ["code already used", "keys not configured"])
async def test_sign_in_works_without_a_refresh_token(apple, monkeypatch, problem):
    if problem == "code already used":
        apple.status["/auth/token"] = 400
    else:
        monkeypatch.setattr(settings, "apple_sign_in_private_key", None)

    result = await _login(_session())

    assert result.access_token


@pytest.mark.parametrize("revoke_status", [200, 400])
async def test_deleting_the_account_revokes_apple_access(apple, revoke_status):
    apple.status["/auth/revoke"] = revoke_status
    user = User(
        id=uuid4(),
        nickname="달",
        provider="apple",
        provider_user_id="001.apple-user",
        apple_refresh_token="refresh-1",
    )

    await delete_user_account(_session(user), user.id)

    sent = apple.requests["/auth/revoke"]
    assert (sent["token"], sent["token_type_hint"]) == ("refresh-1", "refresh_token")
    assert user.deleted_at is not None
    assert user.apple_refresh_token is None
