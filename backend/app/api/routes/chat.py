import asyncio
from datetime import UTC, datetime, timedelta
from typing import Annotated
from uuid import UUID

import asyncpg
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import StringConstraints, field_validator
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user_id, db_session
from app.core.database import AsyncSessionLocal
from app.core.errors import BadRequestError, ForbiddenError, NotFoundError
from app.core.security import get_current_user_id
from app.models.chat import ChatMessage, ChatRead, visible_messages
from app.models.group import Group, GroupMember
from app.models.user import User
from app.schemas.base import ApiModel
from app.services.chat_events import events
from app.services.push_service import send_room_chat_push
from app.services.room_service import _parse_room_id, _require_group_member

router = APIRouter()
Actor = Annotated[UUID, Depends(current_user_id)]
DB = Annotated[AsyncSession, Depends(db_session)]


class EditMessage(ApiModel):
    content: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]

    @field_validator("content")
    @classmethod
    def validate_content(cls, value: str) -> str:
        if any(ord(c) < 32 and c != "\n" for c in value) or value.count("\n") > 8:
            raise ValueError("Invalid message")
        return value


class SendMessage(EditMessage):
    client_id: UUID


class Message(ApiModel):
    id: UUID
    seq: int
    client_id: UUID | None
    sender_id: UUID
    nickname: str
    profile_image_url: str | None
    content: str
    created_at: datetime


def output(message: ChatMessage, user: User, uid: UUID) -> Message:
    return Message(
        id=message.id,
        seq=message.seq,
        client_id=message.client_id if message.sender_id == uid else None,
        sender_id=user.id,
        nickname=user.nickname,
        profile_image_url=user.profile_image_url,
        content=message.content,
        created_at=message.created_at,
    )


@router.get("/{room_id}/chat")
async def history(
    room_id: str,
    session: DB,
    uid: Actor,
    before: Annotated[int | None, Query(gt=0, le=2**53 - 1)] = None,
    after: Annotated[int | None, Query(ge=0, le=2**53 - 1)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 40,
) -> list[Message]:
    room = _parse_room_id(room_id)
    await _require_group_member(session, room, uid)
    stmt = (
        select(ChatMessage, User)
        .join(User)
        .where(ChatMessage.group_id == room, User.deleted_at.is_(None), *visible_messages(uid))
    )
    if before and after is not None:
        raise BadRequestError()
    if before:
        stmt = stmt.where(ChatMessage.seq < before)
    if after is not None:
        stmt = stmt.where(ChatMessage.seq > after).order_by(ChatMessage.seq)
    else:
        stmt = stmt.order_by(ChatMessage.seq.desc())
    return [output(m, u, uid) for m, u in await session.execute(stmt.limit(limit))]


async def notify_room(room: UUID, sender: UUID) -> None:
    async with AsyncSessionLocal() as db:
        await send_room_chat_push(db, room, sender)


@router.post("/{room_id}/chat")
async def send(
    room_id: str, payload: SendMessage, session: DB, uid: Actor, tasks: BackgroundTasks
) -> Message:
    room = _parse_room_id(room_id)
    # Serialize per sender for rate limits and per room for commit-ordered cursors.
    # key_share keeps foreign-key checks (e.g. an ownership transfer) from blocking on us.
    user = await session.scalar(
        select(User)
        .where(User.id == uid, User.deleted_at.is_(None))
        .with_for_update(key_share=True)
    )
    if not user:
        raise ForbiddenError()
    await session.scalar(select(Group.id).where(Group.id == room).with_for_update(key_share=True))
    member = await session.scalar(
        select(GroupMember.id)
        .where(GroupMember.group_id == room, GroupMember.user_id == uid)
        .with_for_update(read=True)
    )
    if not member:
        raise ForbiddenError()
    existing = await session.scalar(
        select(ChatMessage).where(
            ChatMessage.group_id == room,
            ChatMessage.sender_id == uid,
            ChatMessage.client_id == payload.client_id,
        )
    )
    if existing:
        if existing.hidden_at:
            raise NotFoundError()
        return output(existing, user, uid)
    since = datetime.now(UTC) - timedelta(seconds=10)
    recent = list(
        await session.scalars(
            select(ChatMessage.content)
            .where(ChatMessage.sender_id == uid, ChatMessage.created_at >= since)
            .limit(5)
        )
    )
    if len(recent) >= 5 or payload.content in recent:
        raise HTTPException(429, "잠시 뒤 다시 보내 주세요.")
    message = ChatMessage(
        group_id=room, sender_id=uid, content=payload.content, client_id=payload.client_id
    )
    session.add(message)
    await session.commit()
    # After the answer: the sender does not wait for the notification service.
    tasks.add_task(notify_room, room, uid)
    return output(message, user, uid)


async def own_message(session: DB, room_id: str, message_id: UUID, uid: Actor) -> ChatMessage:
    room = _parse_room_id(room_id)
    await _require_group_member(session, room, uid)
    message = await session.scalar(
        select(ChatMessage)
        .where(
            ChatMessage.id == message_id,
            ChatMessage.group_id == room,
            ChatMessage.sender_id == uid,
            ChatMessage.hidden_at.is_(None),
        )
        .with_for_update()
    )
    if not message:
        raise NotFoundError()
    return message


OwnMessage = Annotated[ChatMessage, Depends(own_message)]


# The database trigger tells everyone in the room about both.
@router.patch("/{room_id}/chat/{message_id}")
async def edit(message: OwnMessage, payload: EditMessage, session: DB, uid: Actor) -> Message:
    user = await session.get_one(User, uid)
    message.content = payload.content
    await session.commit()
    return output(message, user, uid)


@router.delete("/{room_id}/chat/{message_id}", status_code=204)
async def remove(message: OwnMessage, session: DB) -> None:
    await session.delete(message)
    await session.commit()


@router.put("/{room_id}/chat/read/{seq}", status_code=204)
async def mark_read(room_id: str, seq: int, session: DB, uid: Actor) -> None:
    room = _parse_room_id(room_id)
    if not 0 < seq < 2**53:
        raise BadRequestError()
    member = await session.scalar(
        select(GroupMember.id).where(GroupMember.group_id == room, GroupMember.user_id == uid)
    )
    if not member:
        raise ForbiddenError()
    if not await session.scalar(
        select(ChatMessage.id).where(
            ChatMessage.group_id == room, ChatMessage.seq == seq, *visible_messages(uid)
        )
    ):
        raise NotFoundError()
    await session.execute(
        insert(ChatRead)
        .values(member_id=member, last_seq=seq)
        .on_conflict_do_update(
            index_elements=["member_id"], set_={"last_seq": func.greatest(seq, ChatRead.last_seq)}
        )
    )
    await session.commit()


async def authorize(token: str, room: UUID) -> None:
    auth = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
    uid = await get_current_user_id(auth)
    async with AsyncSessionLocal() as db:
        await current_user_id(uid, db)
        await _require_group_member(db, room, uid)


@router.websocket("/{room_id}/chat/live")
async def live(socket: WebSocket, room_id: str) -> None:
    await socket.accept()
    try:
        room = _parse_room_id(room_id)
        token = await asyncio.wait_for(socket.receive_text(), 8)
        if not token or len(token) > 8192:
            raise ForbiddenError()
        await authorize(token, room)
        async with events.subscribe(room) as channel:
            await socket.send_text("reset")
            receive = asyncio.create_task(socket.receive())
            change = asyncio.create_task(channel.get())
            try:
                while True:
                    done, _ = await asyncio.wait(
                        (receive, change), return_when=asyncio.FIRST_COMPLETED
                    )
                    if receive in done:
                        if receive.result()["type"] != "websocket.disconnect":
                            await socket.close(1008)
                        return
                    event = change.result()
                    if event == "disconnect":
                        await socket.close(1012)
                        return
                    await authorize(token, room)
                    await socket.send_text(event)
                    change = asyncio.create_task(channel.get())
            finally:
                receive.cancel()
                change.cancel()
                await asyncio.gather(receive, change, return_exceptions=True)
    except WebSocketDisconnect:
        return
    except (HTTPException, ValueError, KeyError):
        await socket.close(4403)
    except (TimeoutError, OSError, asyncpg.PostgresError):
        await socket.close(1013)
