import asyncio
import json
import logging
from collections.abc import Sequence
from typing import Literal
from uuid import UUID

import firebase_admin
from firebase_admin import credentials, messaging
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.dream import DreamGroup
from app.models.group import Group, GroupMember
from app.models.safety import UserBlock
from app.models.user import DeviceToken, User

logger = logging.getLogger(__name__)

AndroidPriority = Literal["high", "normal"]

DREAM_IMPORTANT_CHANNEL_ID = "dream_important"
DREAM_ACTIVITY_CHANNEL_ID = "dream_activity"
# What friends do in a room, which its members can mute.
ROOM_TYPES = {"dream_given", "owner_comment", "dream_comment"}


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


async def send_room_chat_push(session: AsyncSession, group_id: UUID, sender_id: UUID) -> None:
    """Tell the others in a room about a message, without what it says."""
    blockers = select(UserBlock.blocker_id).where(UserBlock.blocked_user_id == sender_id)
    stmt = (
        select(DeviceToken.token)
        .join(GroupMember, GroupMember.user_id == DeviceToken.user_id)
        .where(
            GroupMember.group_id == group_id,
            GroupMember.muted.is_(False),
            GroupMember.user_id != sender_id,
            GroupMember.user_id.not_in(blockers),
            DeviceToken.enabled.is_(True),
            # Not NULL, unlike the other types: apps that old have no chat to open.
            DeviceToken.notification_types.contains(["room_chat"]),
        )
    )
    tokens = list((await session.scalars(stmt)).all())
    if not tokens:
        return
    name = await session.scalar(select(Group.name).where(Group.id == group_id))
    # Hand the connection back while the notification service answers.
    await session.commit()
    room_id = f"g:{group_id}"
    await _deliver(
        session,
        tokens,
        title=name or "꿈방",
        body="새 메시지가 도착했어요.",
        data={"roomId": room_id, "roomName": name or "꿈방", "route": "GroupRoom"},
        notification_type="room_chat",
        channel_id=DREAM_ACTIVITY_CHANNEL_ID,
        priority="high",
        replaces=room_id,
    )


async def send_report_push(session: AsyncSession, target_type: str) -> None:
    """Tell the operator, whose app account uses the support email, to review a report."""
    kind = {
        "dream": "꿈카드",
        "comment": "댓글",
        "chat": "채팅 메시지",
        "user": "사용자",
        "room": "꿈방",
    }[target_type]
    # Sent whatever kinds of notification that phone turned off; those settings are for users.
    stmt = (
        select(DeviceToken.token)
        .join(User, User.id == DeviceToken.user_id)
        .where(
            func.lower(User.email) == settings.app_support_email.lower(),
            DeviceToken.enabled.is_(True),
        )
    )
    tokens = list((await session.scalars(stmt)).all())
    if not tokens:
        logger.error("A report came in, but no phone is signed in with the support email")
    await _deliver(
        session,
        tokens,
        title="새 신고가 들어왔어요",
        body=f"{kind} 신고예요. 24시간 안에 신고 관리 페이지에서 확인해 주세요.",
        data={},
        notification_type="content_report",
        channel_id=DREAM_IMPORTANT_CHANNEL_ID,
        priority="high",
        replaces="content_report",
    )


def _muted_everywhere(dream_id: UUID):
    """Who muted every room of theirs that this card is in."""
    return (
        select(GroupMember.user_id)
        .join(DreamGroup, DreamGroup.group_id == GroupMember.group_id)
        .where(DreamGroup.dream_id == dream_id)
        .group_by(GroupMember.user_id)
        .having(func.bool_and(GroupMember.muted))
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

    stmt = select(DeviceToken.token).where(
        DeviceToken.user_id.in_(unique_recipient_ids),
        DeviceToken.enabled.is_(True),
        or_(
            DeviceToken.notification_types.is_(None),
            DeviceToken.notification_types.contains([notification_type]),
        ),
    )
    if notification_type in ROOM_TYPES:
        stmt = stmt.where(DeviceToken.user_id.not_in(_muted_everywhere(UUID(dream_id))))
    tokens = list((await session.scalars(stmt)).all())
    await _deliver(
        session,
        tokens,
        title=title,
        body=body,
        data={"dreamId": dream_id, "route": "DreamDetail"},
        notification_type=notification_type,
        channel_id=channel_id,
        priority=priority,
    )


async def _deliver(
    session: AsyncSession,
    tokens: list[str],
    title: str,
    body: str,
    data: dict[str, str],
    notification_type: str,
    channel_id: str,
    priority: AndroidPriority,
    replaces: str | None = None,
) -> None:
    """`replaces`: a newer notification with the same value takes the place of the older one."""
    if not tokens or not initialize_firebase():
        return

    messages = [
        messaging.Message(
            token=token,
            notification=messaging.Notification(title=title, body=body),
            data={**data, "notificationType": notification_type, "channelId": channel_id},
            android=messaging.AndroidConfig(
                priority=priority,
                notification=messaging.AndroidNotification(channel_id=channel_id, tag=replaces),
            ),
            apns=messaging.APNSConfig(headers={"apns-collapse-id": replaces})
            if replaces
            else None,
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
