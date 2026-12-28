from datetime import datetime
from typing import Annotated
from uuid import UUID

from pydantic import Field

from app.schemas.base import ApiModel


class DeviceTokenRegister(ApiModel):
    platform: str = Field(pattern="^(android|ios)$")
    token: str = Field(min_length=1, max_length=512)
    # Types the device wants. Left out by older apps, which receive every type.
    # Unknown names are kept so a newer app can register before the server knows them.
    notification_types: list[Annotated[str, Field(max_length=50)]] | None = Field(
        default=None, max_length=20
    )


class DeviceTokenOut(ApiModel):
    id: UUID
    platform: str
    enabled: bool
    created_at: datetime
    updated_at: datetime
    last_seen_at: datetime | None = None
