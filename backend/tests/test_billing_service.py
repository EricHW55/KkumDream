from datetime import UTC, datetime, timedelta
from hashlib import sha256
from unittest.mock import AsyncMock, Mock
from uuid import UUID

import pytest
from fastapi import HTTPException

from app.api.routes import billing
from app.models.subscription import STORE_APP_STORE, STORE_GOOGLE_PLAY
from app.schemas.billing import VerifyPurchaseIn
from app.services import billing_service
from app.services.billing_service import BillingVerificationError, SubscriptionStatus


def test_expected_obfuscated_account_id_matches_mobile_contract() -> None:
    user_id = UUID("00000000-0000-0000-0000-000000000001")
    expected = sha256(f"kkumdream-google-play-account:{user_id}".encode()).hexdigest()

    assert billing_service.expected_obfuscated_account_id(user_id) == expected


def test_expected_app_account_token_matches_mobile_contract() -> None:
    user_id = UUID("00000000-0000-0000-0000-000000000001")

    assert billing_service.expected_app_account_token(user_id) == str(user_id)


def test_validate_verified_status_rejects_wrong_product() -> None:
    user_id = UUID("00000000-0000-0000-0000-000000000001")
    status = SubscriptionStatus(
        store=STORE_GOOGLE_PLAY,
        product_id="other_product",
        state="active",
        expires_at=datetime.now(UTC) + timedelta(days=30),
        auto_renewing=True,
        obfuscated_external_account_id=billing_service.expected_obfuscated_account_id(user_id),
        original_transaction_id=None,
        app_account_token=None,
        raw={},
    )

    with pytest.raises(BillingVerificationError):
        billing_service.validate_verified_status(user_id, status)


def test_validate_verified_status_rejects_wrong_account() -> None:
    user_id = UUID("00000000-0000-0000-0000-000000000001")
    status = SubscriptionStatus(
        store=STORE_GOOGLE_PLAY,
        product_id="kkumdream_pass_monthly",
        state="active",
        expires_at=datetime.now(UTC) + timedelta(days=30),
        auto_renewing=True,
        obfuscated_external_account_id="wrong",
        original_transaction_id=None,
        app_account_token=None,
        raw={},
    )

    with pytest.raises(BillingVerificationError):
        billing_service.validate_verified_status(user_id, status)


def test_validate_verified_status_accepts_matching_ios_payload() -> None:
    user_id = UUID("00000000-0000-0000-0000-000000000001")
    status = SubscriptionStatus(
        store=STORE_APP_STORE,
        product_id="kkumdream_pass_monthly_ios",
        state="active",
        expires_at=datetime.now(UTC) + timedelta(days=30),
        auto_renewing=False,
        obfuscated_external_account_id=None,
        original_transaction_id="1000000123456789",
        app_account_token=str(user_id),
        raw={"bundleId": "com.kkumdreammobile"},
    )

    billing_service.validate_verified_status(user_id, status)


# StoreKit hands the app an upper-case UUID; Apple's signed payload may use either case.
@pytest.mark.parametrize("signed_case", [str.lower, str.upper])
async def test_ios_purchase_is_accepted_whatever_the_uuid_case(monkeypatch, signed_case) -> None:
    user_id = UUID("7e3fb20b-4cdb-47cc-936d-99d65f608138")
    expires = datetime.now(UTC) + timedelta(days=30)
    _stub_app_store(
        monkeypatch,
        {
            "productId": "kkumdream_pass_monthly_ios",
            "bundleId": "com.kkumdreammobile",
            "originalTransactionId": "1000000123456789",
            "appAccountToken": signed_case(str(user_id)),
            "expiresDate": int(expires.timestamp() * 1000),
        },
    )

    result = await billing.verify_purchase(
        VerifyPurchaseIn(
            purchase_token="jws", platform="ios", app_account_token=str(user_id).upper()
        ),
        user_id,
        _empty_session(),
    )

    assert result.active is True


async def test_ios_purchase_of_another_account_is_rejected(monkeypatch) -> None:
    user_id = UUID("7e3fb20b-4cdb-47cc-936d-99d65f608138")
    other_id = UUID("00000000-0000-0000-0000-000000000001")
    _stub_app_store(
        monkeypatch,
        {
            "productId": "kkumdream_pass_monthly_ios",
            "bundleId": "com.kkumdreammobile",
            "originalTransactionId": "1000000123456789",
            "appAccountToken": str(other_id),
            "expiresDate": int((datetime.now(UTC) + timedelta(days=30)).timestamp() * 1000),
        },
    )

    with pytest.raises(HTTPException) as error:
        await billing.verify_purchase(
            VerifyPurchaseIn(
                purchase_token="jws", platform="ios", app_account_token=str(other_id).upper()
            ),
            user_id,
            _empty_session(),
        )

    assert error.value.status_code == 400


def _stub_app_store(monkeypatch, transaction: dict) -> None:
    async def verify(_token: str) -> SubscriptionStatus:
        return billing_service._normalize_apple_transaction(transaction)

    monkeypatch.setattr(billing_service, "verify_apple_purchase_token", verify)


def _empty_session() -> AsyncMock:
    session = AsyncMock()
    session.add = Mock()
    session.scalar.return_value = None
    return session
