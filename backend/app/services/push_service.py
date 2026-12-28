import asyncio
import json
import logging
from collections.abc import Sequence
from typing import Literal
from uuid import UUID

import firebase_admin
from firebase_admin import credentials, messaging
from sqlalchemy import or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.user import DeviceToken

logger = logging.getLogger(__name__)

AndroidPriority = Literal["high", "normal"]

DREAM_IMPORTANT_CHANNEL_ID = "dream_important"
DREAM_ACTIVITY_CHANNEL_ID = "dream_activity"


def initialize_firebase() -> bool:
    if firebase_admin._apps:
        return True
    if not settings.firebase_credentials_json:
        return False

    try:
        info = json.loads(settings.firebase_credentials_json)
        firebase_admin.initialize_app(credentials.Certificate(info))
    except Exception:
        logger.exception("Failed to initialize Firebase Admin SDK")
        return False
    return True


async def send_dream_given_push(
    session: AsyncSession,
    receiver_id: UUID,
    dream_id: str,
    dream_title: str,
) -> None:
    await _send_user_pushes(
        session=session,
        recipient_ids=[receiver_id],
        title="친구의 꿈을 선물받았어요",
        body=f'"{dream_title}"에 담긴 마음을 열어보세요.',
        dream_id=dream_id,
        notification_type="dream_given",
        channel_id=DREAM_IMPORTANT_CHANNEL_ID,
        priority="high",
    )


async def send_owner_comment_push(
    session: AsyncSession,
    giver_id: UUID,
    dream_id: str,
    dream_title: str,
) -> None:
    await _send_user_pushes(
        session=session,
        recipient_ids=[giver_id],
        title="꿈 주인이 마음을 남겼어요",
        body=f'"{dream_title}"에 도착한 답장을 확인해보세요.',
        dream_id=dream_id,
        notification_type="owner_comment",
        channel_id=DREAM_IMPORTANT_CHANNEL_ID,
        priority="high",
    )


async def send_dream_comment_push(
    session: AsyncSession,
    recipient_ids: Sequence[UUID],
    dream_id: str,
    dream_title: str,
) -> None:
    await _send_user_pushes(
        session=session,
        recipient_ids=recipient_ids,
        title="꿈에 대한 반응이 도착했어요",
        body=f'"{dream_title}"에 남겨진 마음을 확인해보세요.',
        dream_id=dream_id,
        notification_type="dream_comment",
        channel_id=DREAM_ACTIVITY_CHANNEL_ID,
        priority="normal",
    )


async def send_dream_claimed_push(
    session: AsyncSession,
    giver_id: UUID,
    dream_id: str,
    dream_title: str,
) -> None:
    await _send_user_pushes(
        session=session,
        recipient_ids=[giver_id],
        title="전하는 꿈이 받아졌어요",
        body=f'"{dream_title}"이 상대의 보관함에 조용히 도착했어요.',
        dream_id=dream_id,
        notification_type="dream_claimed",
        channel_id=DREAM_ACTIVITY_CHANNEL_ID,
        priority="normal",
    )


async def send_dream_ready_push(
    session: AsyncSession,
    giver_id: UUID,
    dream_id: str,
    dream_title: str,
) -> None:
    await _send_user_pushes(
        session=session,
        recipient_ids=[giver_id],
        title="전한 꿈의 장면이 완성됐어요",
        body=f'"{dream_title}"에 그려진 장면을 확인해보세요.',
        dream_id=dream_id,
        notification_type="dream_ready",
        channel_id=DREAM_ACTIVITY_CHANNEL_ID,
        priority="normal",
    )


async def _send_user_pushes(
    session: AsyncSession,
    recipient_ids: Sequence[UUID],
    title: str,
    body: str,
    dream_id: str,
    notification_type: str,
    channel_id: str,
    priority: AndroidPriority,
) -> None:
    unique_recipient_ids = list(dict.fromkeys(recipient_ids))
    if not unique_recipient_ids:
        return

    tokens = list(
        (
            await session.scalars(
                select(DeviceToken.token).where(
                    DeviceToken.user_id.in_(unique_recipient_ids),
                    DeviceToken.enabled.is_(True),
                    or_(
                        DeviceToken.notification_types.is_(None),
                        DeviceToken.notification_types.contains([notification_type]),
                    ),
                )
            )
        ).all()
    )
    if not tokens or not initialize_firebase():
        return

    messages = [
        messaging.Message(
            token=token,
            notification=messaging.Notification(title=title, body=body),
            data={
                "dreamId": dream_id,
                "route": "DreamDetail",
                "notificationType": notification_type,
                "channelId": channel_id,
            },
            android=messaging.AndroidConfig(
                priority=priority,
                notification=messaging.AndroidNotification(channel_id=channel_id),
            ),
        )
        for token in tokens
    ]
    try:
        # The SDK blocks on HTTP; keep it off the event loop.
        batch = await asyncio.to_thread(messaging.send_each, messages)
    except Exception:
        logger.exception("Failed to send FCM push notifications")
        return

    dead_tokens = []
    for token, response in zip(tokens, batch.responses, strict=True):
        if isinstance(response.exception, messaging.UnregisteredError):
            dead_tokens.append(token)
        elif not response.success:
            logger.error("Failed to send FCM push", exc_info=response.exception)
    if dead_tokens:
        # The app was uninstalled or its token rotated; re-registering enables it again.
        await session.execute(
            update(DeviceToken).where(DeviceToken.token.in_(dead_tokens)).values(enabled=False)
        )
        await session.commit()
