from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import create_app
from app.models.user import User
from app.services import storage_service
from app.services.user_service import delete_user_account


def test_account_deletion_page() -> None:
    client = TestClient(create_app())

    response = client.get("/account-deletion")

    assert response.status_code == 200
    assert "text/html" in response.headers["content-type"]
    assert "계정 및 데이터 삭제 안내" in response.text
    assert "삭제 요청" in response.text
    assert "yueric55@gmail.com" in response.text


@pytest.fixture
def bucket(monkeypatch):
    """A stand-in for the R2 bucket that keeps object keys in a set."""
    fake = SimpleNamespace(keys=set(), fails=False)

    def list_objects_v2(Bucket, Prefix):
        if fake.fails:
            raise ClientError({"Error": {"Code": "500"}}, "ListObjectsV2")
        return {"Contents": [{"Key": key} for key in fake.keys if key.startswith(Prefix)]}

    def delete_objects(Bucket, Delete):
        fake.keys -= {item["Key"] for item in Delete["Objects"]}
        return {}

    def delete_object(Bucket, Key):
        fake.keys.discard(Key)

    fake.list_objects_v2 = list_objects_v2
    fake.delete_objects = delete_objects
    fake.delete_object = delete_object
    monkeypatch.setattr(storage_service, "_r2_client", lambda: fake)
    return fake


def _user_with_image(key: str) -> User:
    return User(
        id=uuid4(),
        nickname="달",
        provider="google",
        provider_user_id="google-1",
        profile_image_url=f"{settings.r2_public_base_url}/{key}",
    )


async def _delete(user: User) -> None:
    session = AsyncMock()
    session.scalar.return_value = user
    session.scalars.return_value = Mock(all=lambda: [])
    await delete_user_account(session, user.id)


async def test_deleting_the_account_removes_every_stored_profile_image(bucket) -> None:
    user = _user_with_image("profiles/current.webp")
    own = {f"profiles/{user.id}/avatar/{name}.webp" for name in ("old", "current")}
    others = {f"profiles/{uuid4()}/avatar/a.webp", f"dreams/{uuid4()}/card.webp"}
    bucket.keys = own | others

    await _delete(user)

    assert bucket.keys == others


async def test_deleting_the_account_keeps_an_image_that_belongs_to_someone_else(bucket) -> None:
    victims_image = f"profiles/{uuid4()}/avatar/a.webp"
    bucket.keys = {victims_image}

    await _delete(_user_with_image(victims_image))

    assert bucket.keys == {victims_image}


async def test_the_account_is_deleted_even_if_storage_fails(bucket, caplog) -> None:
    bucket.fails = True
    user = _user_with_image("profiles/current.webp")

    await _delete(user)

    assert user.deleted_at is not None
    assert str(user.id) in caplog.text


@pytest.mark.parametrize("owner", ["me", "someone else"])
async def test_replacing_a_profile_image_only_removes_your_own_file(bucket, owner) -> None:
    me = uuid4()
    previous = f"profiles/{me if owner == 'me' else uuid4()}/avatar/a.webp"
    bucket.keys = {previous}

    await storage_service.delete_profile_image(
        me, f"{settings.r2_public_base_url}/{previous}"
    )

    assert bucket.keys == (set() if owner == "me" else {previous})
