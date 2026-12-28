from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy import delete, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user_id, db_session
from app.core.errors import NotFoundError
from app.models.dream import Dream
from app.models.social import Favorite
from app.models.user import User
from app.schemas.dream import DreamOut
from app.services.dream_service import _attach_group_ids_batch, to_dream_out
from app.services.safety_service import blocked_user_ids_for

router = APIRouter()
Actor = Annotated[UUID, Depends(current_user_id)]
DB = Annotated[AsyncSession, Depends(db_session)]


async def archive_access(session: AsyncSession, uid: UUID):
    blocked = await blocked_user_ids_for(session, uid)
    return (
        Dream.status != "draft",
        Dream.hidden_at.is_(None),
        or_(Dream.giver_id == uid, Dream.receiver_id == uid),
        Dream.giver_id.not_in(blocked),
        or_(Dream.receiver_id.is_(None), Dream.receiver_id.not_in(blocked)),
    )


@router.get("/favorites")
async def favorite_ids(session: DB, uid: Actor) -> list[UUID]:
    stmt = (
        select(Favorite.dream_id)
        .join(Dream)
        .where(Favorite.user_id == uid, *await archive_access(session, uid))
        .order_by(Favorite.created_at.desc(), Favorite.dream_id.desc())
    )
    return list(await session.scalars(stmt))


@router.put("/{dream_id}/favorite", status_code=204)
async def add_favorite(dream_id: UUID, session: DB, uid: Actor) -> None:
    owner = select(User.id).where(User.id == uid, User.deleted_at.is_(None))
    if not await session.scalar(owner.with_for_update(read=True)):
        raise NotFoundError()
    stmt = select(Dream.id).where(Dream.id == dream_id, *await archive_access(session, uid))
    if not await session.scalar(stmt.with_for_update(read=True)):
        raise NotFoundError()
    await session.execute(
        insert(Favorite).values(user_id=uid, dream_id=dream_id).on_conflict_do_nothing()
    )
    await session.commit()


@router.delete("/{dream_id}/favorite", status_code=204)
async def remove_favorite(dream_id: UUID, session: DB, uid: Actor) -> None:
    await session.execute(
        delete(Favorite).where(Favorite.user_id == uid, Favorite.dream_id == dream_id)
    )
    await session.commit()


@router.get("/collection")
async def collection(
    session: DB,
    uid: Actor,
    box: Literal["inbox", "outbox", "showcase"],
    offset: Annotated[int, Query(ge=0, le=1000000)] = 0,
) -> list[DreamOut]:
    owner = Dream.receiver_id if box == "inbox" else Dream.giver_id
    stmt = select(Dream).where(owner == uid, *await archive_access(session, uid))
    if box != "showcase":
        stmt = stmt.join(Favorite).where(Favorite.user_id == uid)
    stmt = (
        stmt.order_by(Dream.given_at.desc().nullslast(), Dream.id.desc()).offset(offset).limit(30)
    )
    dreams = await _attach_group_ids_batch(session, list(await session.scalars(stmt)))
    return [to_dream_out(d, uid) for d in dreams]
