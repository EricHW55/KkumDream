from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import Field
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user_id, db_session
from app.api.routes.collection import archive_access
from app.core.errors import BadRequestError, NotFoundError
from app.models.dream import Dream
from app.models.social import FeaturedDream, RoomProfile
from app.models.user import User
from app.schemas.base import ApiModel
from app.schemas.dream import DreamDesign
from app.services.billing_service import has_active_pass
from app.services.room_service import _parse_room_id, _require_group_member
from app.services.safety_service import blocked_user_ids_for

router = APIRouter()
Actor = Annotated[UUID, Depends(current_user_id)]
DB = Annotated[AsyncSession, Depends(db_session)]


class ProfileEdit(ApiModel):
    bio: str = Field(max_length=60)
    dream_ids: list[UUID] = Field(max_length=3)


class CardFront(ApiModel):
    id: UUID
    title: str | None
    thumbnail_url: str | None
    image_url: str | None
    design: DreamDesign


class Profile(ApiModel):
    nickname: str
    profile_image_url: str | None
    bio: str
    has_pass: bool
    cards: list[CardFront]


async def profile(session: DB, uid: UUID) -> Profile:
    user = await session.get(User, uid)
    if user is None or user.deleted_at:
        raise NotFoundError()
    bio = await session.get(RoomProfile, uid)
    stmt = (
        select(
            Dream.id,
            Dream.title,
            Dream.title_visible,
            Dream.thumbnail_url,
            Dream.image_url,
            Dream.design,
        )
        .join(FeaturedDream)
        .where(
            FeaturedDream.user_id == uid, Dream.giver_id == uid, *await archive_access(session, uid)
        )
        .order_by(FeaturedDream.slot)
    )
    cards = [
        CardFront(
            id=d.id,
            title=d.title if d.title_visible else None,
            image_url=d.image_url,
            thumbnail_url=d.thumbnail_url,
            design=d.design,
        )
        for d in await session.execute(stmt)
    ]
    return Profile(
        nickname=user.nickname,
        profile_image_url=user.profile_image_url,
        bio=bio.bio if bio else "",
        has_pass=await has_active_pass(session, uid),
        cards=cards,
    )


@router.get("/rooms/{room_id}/profiles/{target}")
async def member_profile(room_id: str, target: UUID, session: DB, uid: Actor) -> Profile:
    room = _parse_room_id(room_id)
    await _require_group_member(session, room, uid)
    await _require_group_member(session, room, target)
    # One-directional (shadow block): the blocked person must not notice.
    if target in await blocked_user_ids_for(session, uid):
        raise NotFoundError()
    return await profile(session, target)


@router.get("/profiles/me")
async def my_profile(session: DB, uid: Actor) -> Profile:
    return await profile(session, uid)


@router.put("/profiles/me")
async def update_profile(payload: ProfileEdit, session: DB, uid: Actor) -> Profile:
    bio = payload.bio.strip()
    if len(bio.splitlines()) > 1 or len(set(payload.dream_ids)) != len(payload.dream_ids):
        raise BadRequestError()
    # Serialize full replacements across devices, including an initially empty profile.
    owner = select(User.id).where(User.id == uid, User.deleted_at.is_(None)).with_for_update()
    if not await session.scalar(owner):
        raise NotFoundError()
    if payload.dream_ids:
        valid = await session.scalars(
            select(Dream.id)
            .where(
                Dream.id.in_(payload.dream_ids),
                Dream.giver_id == uid,
                *await archive_access(session, uid),
            )
            .with_for_update(read=True)
        )
        if set(valid) != set(payload.dream_ids):
            raise NotFoundError()
    await session.execute(
        insert(RoomProfile)
        .values(user_id=uid, bio=bio)
        .on_conflict_do_update(index_elements=["user_id"], set_={"bio": bio})
    )
    await session.execute(delete(FeaturedDream).where(FeaturedDream.user_id == uid))
    session.add_all(
        FeaturedDream(user_id=uid, dream_id=did, slot=n)
        for n, did in enumerate(payload.dream_ids, 1)
    )
    await session.commit()
    return await profile(session, uid)
