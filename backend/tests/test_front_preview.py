from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import UnidentifiedImageError

from app.api.deps import current_user_id, db_session
from app.api.routes import dreams as dream_routes
from app.core.errors import ForbiddenError
from app.services import dream_service, storage_service


def _dream(version: int | None, content_hash: str | None = "a1") -> SimpleNamespace:
    return SimpleNamespace(
        id=uuid4(),
        giver_id=uuid4(),
        receiver_id=uuid4(),
        status="given",
        hidden_at=None,
        front_preview_url="https://img.test/front.webp" if version else None,
        front_preview_version=version,
        front_preview_hash=content_hash if version else None,
    )


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("stored", "uploaded", "content_hash", "stores", "prunes"),
    [
        (None, 5, "a1", True, False),
        (5, 5, "a1", False, False),
        (5, 5, "b2", True, False),
        (4, 5, "a1", True, True),
        (5, 4, "b2", False, False),
    ],
)
async def test_front_preview_storage_rules(
    monkeypatch, stored, uploaded, content_hash, stores, prunes
) -> None:
    dream = _dream(stored)
    store = AsyncMock(return_value="https://img.test/new.webp")
    monkeypatch.setattr(dream_service, "get_dream_for_user", AsyncMock(return_value=dream))
    monkeypatch.setattr(dream_service, "_attach_group_ids", AsyncMock(return_value=dream))
    monkeypatch.setattr(dream_service, "store_front_preview", store)

    await dream_service.set_front_preview(
        AsyncMock(), dream.giver_id, dream.id, uploaded, b"png", content_hash
    )

    assert store.await_count == int(stores)
    if stores:
        assert store.await_args.kwargs["prune_old_versions"] is prunes
        assert dream.front_preview_version == uploaded
    else:
        assert dream.front_preview_version == stored


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("role", "allowed"), [("giver_id", True), ("receiver_id", True), (None, False)]
)
async def test_only_giver_and_receiver_can_upload(monkeypatch, role, allowed) -> None:
    dream = _dream(None)
    store = AsyncMock(return_value="https://img.test/new.webp")
    monkeypatch.setattr(dream_service, "get_dream_for_user", AsyncMock(return_value=dream))
    monkeypatch.setattr(dream_service, "_attach_group_ids", AsyncMock(return_value=dream))
    monkeypatch.setattr(dream_service, "store_front_preview", store)
    user_id = getattr(dream, role) if role else uuid4()

    upload = dream_service.set_front_preview(AsyncMock(), user_id, dream.id, 5, b"png", "a1")
    if allowed:
        await upload
    else:
        with pytest.raises(ForbiddenError):
            await upload

    assert store.await_count == int(allowed)


@pytest.mark.asyncio
@pytest.mark.parametrize("prune", [True, False])
async def test_old_previews_are_listed_only_when_pruning(monkeypatch, prune) -> None:
    cleanup = Mock()
    monkeypatch.setattr(storage_service, "_to_webp", Mock(return_value=b"webp"))
    monkeypatch.setattr(storage_service, "_upload", Mock())
    monkeypatch.setattr(storage_service, "_delete_other_front_previews", cleanup)

    await storage_service.store_front_preview(uuid4(), 5, b"png", "a1", prune_old_versions=prune)

    assert cleanup.call_count == int(prune)


@pytest.mark.parametrize(
    ("content_hash", "expected"), [("a1", 400), ("f" * 65, 422), ("a&b", 422)]
)
def test_bad_front_preview_uploads_are_client_errors(monkeypatch, content_hash, expected) -> None:
    monkeypatch.setattr(
        dream_routes, "set_front_preview", AsyncMock(side_effect=UnidentifiedImageError)
    )
    app = FastAPI()
    app.include_router(dream_routes.router)
    app.dependency_overrides[current_user_id] = uuid4
    app.dependency_overrides[db_session] = lambda: None
    response = TestClient(app).post(
        f"/{uuid4()}/front-preview",
        files={"file": ("a.png", b"not an image", "image/png")},
        data={"version": "5", "content_hash": content_hash},
    )
    assert response.status_code == expected
