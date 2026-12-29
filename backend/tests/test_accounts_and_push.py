from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from firebase_admin import messaging
from google.auth.exceptions import GoogleAuthError, TransportError
from sqlalchemy.exc import IntegrityError

from app.api.routes import auth
from app.core import security
from app.core.config import settings
from app.models.user import User
from app.services import billing_service, push_service, user_service


@pytest.mark.parametrize(
    ("result", "expected"),
    [
        ({"sub": "1", "email": "a@b.c", "email_verified": True}, None),
        ({"sub": "1", "email": "a@b.c", "email_verified": False}, 401),
        ({"sub": "1", "email_verified": True}, 401),
        (ValueError("expired"), 401),
        (GoogleAuthError("wrong issuer"), 401),
        (TransportError("offline"), 503),
    ],
)
async def test_google_token_verification(monkeypatch, result, expected):
    verify = Mock(side_effect=[result])
    monkeypatch.setattr(auth.google_id_token, "verify_oauth2_token", verify)
    monkeypatch.setattr(settings, "google_web_client_id", "client")
    if expected is None:
        assert await auth._verify_google_id_token("token") == result
        assert verify.call_args.args[2] == "client"
        return
    with pytest.raises(HTTPException) as error:
        await auth._verify_google_id_token("token")
    assert error.value.status_code == expected


async def test_unusable_app_token_asks_for_sign_in(monkeypatch):
    monkeypatch.setattr(settings, "supabase_jwt_secret", None)
    with pytest.raises(HTTPException) as error:
        await security.get_current_user_id(
            HTTPAuthorizationCredentials(scheme="Bearer", credentials="expired")
        )
    assert error.value.status_code == 401


async def test_push_disables_only_unregistered_devices(monkeypatch):
    responses = [
        SimpleNamespace(success=True, exception=None),
        SimpleNamespace(success=False, exception=messaging.UnregisteredError("gone")),
        SimpleNamespace(success=False, exception=RuntimeError("temporary")),
    ]
    monkeypatch.setattr(push_service, "initialize_firebase", lambda: True)
    monkeypatch.setattr(
        messaging, "send_each", Mock(return_value=SimpleNamespace(responses=responses))
    )
    session = AsyncMock()
    session.scalars.return_value = Mock(all=lambda: ["ok", "gone", "flaky"])
    await push_service.send_dream_given_push(session, uuid4(), "dream", "title")
    statement = session.execute.await_args.args[0]
    assert ["gone"] in statement.compile().params.values()
    session.commit.assert_awaited_once()


async def test_one_bad_token_does_not_stop_reconciliation(monkeypatch):
    subs = [SimpleNamespace(id=n, purchase_token=n, user_id=n, latest_notification_type=None)
            for n in ("bad", "good")]
    session = AsyncMock()
    session.scalars.return_value = Mock(all=lambda: subs)

    async def verify(token):
        if token == "bad":
            raise billing_service.BillingVerificationError("410")
        return "status"

    write = Mock()
    monkeypatch.setattr(billing_service, "verify_purchase_token", verify)
    monkeypatch.setattr(billing_service, "validate_verified_status", Mock())
    monkeypatch.setattr(billing_service, "_write_status", write)
    assert await billing_service.reconcile_active_subscriptions(session) == 1
    write.assert_called_once_with(subs[1], "good", "status", None)


async def test_long_account_name_fits_the_nickname_column():
    session = AsyncMock()
    session.add = Mock()
    session.scalar.return_value = None

    user = await user_service.get_or_create_social_user(
        session, "google", "1", email="a@b.c", nickname="가" * 80
    )

    assert user.nickname == "가" * User.nickname.type.length


async def test_repeated_first_login_returns_the_account_created_meanwhile():
    created = User(nickname="달", provider="google", provider_user_id="1")
    session = AsyncMock()
    session.add = Mock()
    session.scalar.side_effect = [None, created]
    session.commit.side_effect = [IntegrityError("insert", {}, Exception()), None]

    user = await user_service.get_or_create_social_user(
        session, "google", "1", email="a@b.c", nickname="달"
    )

    assert user is created
    session.rollback.assert_awaited_once()
