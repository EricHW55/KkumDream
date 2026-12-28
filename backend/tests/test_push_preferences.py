"""Token filtering runs in SQL, so it needs real Postgres; see test_social.py for the opt-in."""

from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from firebase_admin import messaging

from app.core.database import AsyncSessionLocal
from app.services import push_service
from tests.test_social import auth, people, pytestmark  # noqa: F401

SENDERS = {
    "dream_given": lambda db, uid: push_service.send_dream_given_push(db, uid, "d", "t"),
    "dream_ready": lambda db, uid: push_service.send_dream_ready_push(db, uid, "d", "t"),
    "owner_comment": lambda db, uid: push_service.send_owner_comment_push(db, uid, "d", "t"),
    "dream_comment": lambda db, uid: push_service.send_dream_comment_push(db, [uid], "d", "t"),
    "dream_claimed": lambda db, uid: push_service.send_dream_claimed_push(db, uid, "d", "t"),
}


@pytest.fixture
def delivered(monkeypatch):
    """Send every type to one user and return the types each token received."""
    sent = []

    def send_each(messages):
        sent.extend((m.token, m.data["notificationType"]) for m in messages)
        return SimpleNamespace(
            responses=[SimpleNamespace(success=True, exception=None) for _ in messages]
        )

    monkeypatch.setattr(push_service, "initialize_firebase", lambda: True)
    monkeypatch.setattr(messaging, "send_each", Mock(side_effect=send_each))

    async def run(uid, token):
        sent.clear()
        async with AsyncSessionLocal() as db:
            for send in SENDERS.values():
                await send(db, uid)
        return {kind for sent_token, kind in sent if sent_token == token}

    return run


async def register(client, uid, token, **extra):
    response = await client.post(
        "devices", headers=auth(uid), json={"platform": "android", "token": token, **extra}
    )
    assert response.status_code == 200


@pytest.mark.parametrize("disabled", SENDERS)
async def test_disabled_type_is_not_sent_to_that_device(people, delivered, disabled):  # noqa: F811
    client, uid, *_ = people
    chosen, other = f"chosen-{uid}", f"other-{uid}"
    enabled = SENDERS.keys() - {disabled}
    await register(client, uid, chosen, notificationTypes=sorted(enabled))
    await register(client, uid, other, notificationTypes=sorted(SENDERS))
    assert await delivered(uid, chosen) == enabled
    assert await delivered(uid, other) == SENDERS.keys()


async def test_older_app_without_the_field_receives_everything(people, delivered):  # noqa: F811
    client, uid, *_ = people
    token = f"old-{uid}"
    await register(client, uid, token)
    assert await delivered(uid, token) == SENDERS.keys()


async def test_registering_again_replaces_the_choice(people, delivered):  # noqa: F811
    client, uid, *_ = people
    token = f"again-{uid}"
    await register(client, uid, token, notificationTypes=["dream_ready", "from_a_newer_app"])
    assert await delivered(uid, token) == {"dream_ready"}
    # Only the local morning reminder is on.
    await register(client, uid, token, notificationTypes=[])
    assert await delivered(uid, token) == set()
    await register(client, uid, token)
    assert await delivered(uid, token) == SENDERS.keys()
