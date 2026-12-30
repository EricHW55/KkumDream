import asyncio
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile, status
from google.auth.exceptions import GoogleAuthError, TransportError
from google.auth.transport.requests import Request as GoogleAuthRequest
from google.oauth2 import id_token as google_id_token
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user_id, db_session
from app.core.config import settings
from app.core.security import create_app_access_token
from app.models.user import User
from app.schemas.user import (
    AppleLoginRequest,
    AuthSessionOut,
    GoogleLoginRequest,
    UserOut,
    UserUpdate,
)
from app.services.apple_auth_service import (
    exchange_apple_authorization_code,
    verify_apple_identity_token,
)
from app.services.user_service import (
    delete_user_account,
    get_or_create_mock_user,
    get_or_create_social_user,
    get_user,
    update_user_profile,
)
from app.services.storage_service import delete_profile_image, store_profile_image

router = APIRouter()


@router.post("/login")
async def login() -> dict[str, str]:
    return {
        "message": "Use Supabase Auth on the client and send its bearer token to this API.",
    }


@router.post("/logout")
async def logout() -> dict[str, bool]:
    return {"ok": True}


@router.post("/google", response_model=AuthSessionOut)
async def google_login(
    payload: GoogleLoginRequest,
    session: AsyncSession = Depends(db_session),
) -> AuthSessionOut:
    google_user = await _verify_google_id_token(payload.id_token)
    user = await get_or_create_social_user(
        session,
        "google",
        google_user["sub"],
        email=google_user["email"],
        nickname=google_user.get("name") or google_user["email"],
        profile_image_url=google_user.get("picture"),
    )
    return _start_session(user)


@router.post("/apple", response_model=AuthSessionOut)
async def apple_login(
    payload: AppleLoginRequest,
    session: AsyncSession = Depends(db_session),
) -> AuthSessionOut:
    apple_user = await verify_apple_identity_token(payload.identity_token, payload.nonce)
    user = await get_or_create_social_user(
        session,
        "apple",
        apple_user["sub"],
        email=apple_user.get("email"),
        # Apple shares the name only once, and people may hide their email.
        nickname=(payload.full_name or "").strip() or "꿈드림 친구",
        apple_refresh_token=await exchange_apple_authorization_code(
            payload.authorization_code
        ),
    )
    return _start_session(user)


def _start_session(user: User) -> AuthSessionOut:
    if user.deleted_at is not None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account has been deleted",
        )
    if user.suspended_until is not None and user.suspended_until > datetime.now(UTC):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Account is suspended until {user.suspended_until.isoformat()}",
        )
    return AuthSessionOut(
        access_token=create_app_access_token(user.id),
        user=UserOut.model_validate(user),
    )


@router.post("/refresh", response_model=AuthSessionOut)
async def refresh_session(
    user_id: UUID = Depends(current_user_id),
    session: AsyncSession = Depends(db_session),
) -> AuthSessionOut:
    """Trade a sign-in that still works for one that starts its time over."""
    user = await get_user(session, user_id)
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Invalid token")
    return _start_session(user)


@router.get("/me", response_model=UserOut)
async def me(
    user_id: UUID = Depends(current_user_id),
    session: AsyncSession = Depends(db_session),
) -> UserOut:
    user = await get_user(session, user_id)
    if user is None:
        user = await get_or_create_mock_user(session, user_id)
    return UserOut.model_validate(user)


@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
async def delete_me(
    user_id: UUID = Depends(current_user_id),
    session: AsyncSession = Depends(db_session),
) -> Response:
    await delete_user_account(session, user_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.patch("/me", response_model=UserOut)
async def update_me(
    payload: UserUpdate,
    user_id: UUID = Depends(current_user_id),
    session: AsyncSession = Depends(db_session),
) -> UserOut:
    user = await update_user_profile(
        session,
        user_id,
        payload.nickname,
        payload.profile_image_url,
    )
    return UserOut.model_validate(user)


@router.post("/me/profile-image", response_model=UserOut)
async def upload_profile_image(
    file: UploadFile = File(...),
    user_id: UUID = Depends(current_user_id),
    session: AsyncSession = Depends(db_session),
) -> UserOut:
    if file.content_type and not file.content_type.startswith("image/"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="이미지 파일만 업로드할 수 있어요.",
        )

    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="업로드할 이미지가 비어 있어요.",
        )
    if len(image_bytes) > 5 * 1024 * 1024:
        raise HTTPException(
            status_code=413,
            detail="프로필 이미지는 5MB 이하로 업로드해주세요.",
        )

    existing_user = await get_user(session, user_id)
    previous_profile_image_url = (
        existing_user.profile_image_url if existing_user is not None else None
    )
    image_url = await store_profile_image(user_id, image_bytes)
    user = await update_user_profile(session, user_id, None, image_url)
    await delete_profile_image(user_id, previous_profile_image_url, keep_url=image_url)
    return UserOut.model_validate(user)


async def _verify_google_id_token(id_token: str) -> dict[str, Any]:
    try:
        # Checks signature, expiry, issuer and audience against Google's public keys.
        data = await asyncio.to_thread(
            google_id_token.verify_oauth2_token,
            id_token,
            GoogleAuthRequest(),
            settings.google_web_client_id or None,
            clock_skew_in_seconds=10,
        )
    except TransportError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not verify Google token",
        ) from exc
    except (ValueError, GoogleAuthError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid Google token"
        ) from exc

    if data.get("email_verified") is not True:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google email is not verified",
        )
    if not data.get("sub") or not data.get("email"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Incomplete Google token"
        )
    return data
