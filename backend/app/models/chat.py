from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    BigInteger,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class ChatMessage(Base):
    __tablename__ = "room_chat"
    __table_args__ = (
        UniqueConstraint("group_id", "sender_id", "client_id"),
        Index("ix_chat_room_seq", "group_id", "seq"),
        Index("ix_chat_sender_time", "sender_id", "created_at"),
    )
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    seq: Mapped[int] = mapped_column(BigInteger, Identity(always=True), unique=True)
    group_id: Mapped[UUID] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"))
    sender_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    client_id: Mapped[UUID]
    content: Mapped[str] = mapped_column(String(300))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.clock_timestamp()
    )
    hidden_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ChatRead(Base):
    __tablename__ = "chat_reads"
    member_id: Mapped[UUID] = mapped_column(
        ForeignKey("group_members.id", ondelete="CASCADE"), primary_key=True
    )
    last_seq: Mapped[int] = mapped_column(BigInteger)


def visible_messages(uid: UUID):
    from sqlalchemy import select

    from app.models.safety import UserBlock

    return (
        ChatMessage.hidden_at.is_(None),
        ChatMessage.sender_id.not_in(
            select(UserBlock.blocked_user_id).where(UserBlock.blocker_id == uid)
        ),
        ChatMessage.sender_id.not_in(
            select(UserBlock.blocker_id).where(UserBlock.blocked_user_id == uid)
        ),
    )
