"""Token filtering runs in SQL, so it needs real Postgres; see test_social.py for the opt-in."""

from types import SimpleNamespace
from unittest.mock import Mock
from uuid import UUID, uuid4

import pytest
from firebase_admin import messaging

from app.core.database import AsyncSessionLocal
from app.models import DreamGroup, Group, GroupMember, UserBlock
from app.services import push_service
from tests.test_social import auth, people, pytestmark  # noqa: F401

SENDERS = {
    "dream_given": lambda db, uid, c: push_service.send_dream_given_push(db, uid, c, "t"),
    "dream_ready": lambda db, uid, c: push_service.send_dream_ready_push(db, uid, c, "t"),
    "owner_comment": lambda db, uid, c: push_service.send_owner_comment_push(db, uid, c, "t"),
    "dream_comment": lambda db, uid, c: push_service.send_dream_comment_push(db, [uid], c, "t"),
    "dream_claimed": lambda db, uid, c: push_service.send_dream_claimed_push(db, uid, c, "t"),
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

    async def run(uid, token, card=None):
        sent.clear()
        async with AsyncSessionLocal() as db:
            for send in SENDERS.values():
                await send(db, uid, str(card or uuid4()))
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


async def test_muting_a_room_silences_what_friends_do_there(people, delivered):  # noqa: F811
    client, uid, friend, outsider, room, card = people
    tokens = {person: f"room-{person}" for person in (uid, friend)}
    for person, token in tokens.items():
        await register(client, person, token)
    async with AsyncSessionLocal() as db:
        db.add(DreamGroup(dream_id=card, group_id=UUID(room.removeprefix("rooms/g:"))))
        await db.commit()

    async def turn(enabled, person=uid):
        url = f"{room}/notifications"
        return await client.put(url, json={"enabled": enabled}, headers=auth(person))

    async def shown(person):
        rooms = (await client.get("rooms", headers=auth(person))).json()
        return [item["notificationsEnabled"] for item in rooms]

    assert (await turn(False, outsider)).status_code == 403
    assert await shown(uid) == [True]
    assert (await turn(False)).status_code == 204
    assert (await shown(uid), await shown(friend)) == ([False], [True])

    # The picture and the claim of a card one sent are not about the room.
    assert await delivered(uid, tokens[uid], card) == {"dream_ready", "dream_claimed"}
    assert await delivered(friend, tokens[friend], card) == SENDERS.keys()
    assert await delivered(uid, tokens[uid]) == SENDERS.keys()

    assert (await turn(True)).status_code == 204
    assert await delivered(uid, tokens[uid], card) == SENDERS.keys()


async def test_a_card_also_shared_in_a_louder_room_still_notifies(people, delivered):  # noqa: F811
    client, uid, _, _, room, card = people
    token, louder = f"louder-{uid}", uuid4()
    await register(client, uid, token)
    async with AsyncSessionLocal() as db:
        db.add(Group(id=louder, name="다른 방", invite_code=louder.hex[:15], owner_id=uid))
        await db.flush()
        db.add(GroupMember(group_id=louder, user_id=uid))
        for group in (louder, UUID(room.removeprefix("rooms/g:"))):
            db.add(DreamGroup(dream_id=card, group_id=group))
        await db.commit()
    url = f"{room}/notifications"
    assert (await client.put(url, json={"enabled": False}, headers=auth(uid))).is_success
    assert await delivered(uid, token, card) == SENDERS.keys()


async def test_a_chat_message_reaches_the_others_in_the_room(people, monkeypatch):  # noqa: F811
    client, uid, friend, outsider, room, _ = people
    sent = []

    def send_each(messages):
        sent.extend(messages)
        ok = SimpleNamespace(success=True, exception=None)
        return SimpleNamespace(responses=[ok for _ in messages])

    monkeypatch.setattr(push_service, "initialize_firebase", lambda: True)
    monkeypatch.setattr(messaging, "send_each", send_each)
    for person in (uid, friend, outsider):
        await register(client, person, f"chat-{person}", notificationTypes=["room_chat"])
    # An app without this setting could neither turn it off nor open the room.
    await register(client, friend, f"chat-old-{friend}")
    await register(client, friend, f"chat-off-{friend}", notificationTypes=["dream_given"])

    async def write(content, person=uid):
        sent.clear()
        body = {"clientId": str(uuid4()), "content": content}
        response = await client.post(f"{room}/chat", json=body, headers=auth(person))
        assert response.is_success
        return [message.token for message in sent]

    assert await write("비밀 이야기") == [f"chat-{friend}"]
    message = sent[0]
    assert message.data["route"] == "GroupRoom"
    assert "rooms/" + message.data["roomId"] == room
    assert message.notification.title == message.data["roomName"] == "테스트"
    # What was written stays out of the notification service.
    assert "비밀" not in str(message)

    url = f"{room}/notifications"
    await client.put(url, json={"enabled": False}, headers=auth(friend))
    assert await write("둘") == []
    await client.put(url, json={"enabled": True}, headers=auth(friend))
    assert await write("셋") == [f"chat-{friend}"]

    async with AsyncSessionLocal() as db:
        db.add(UserBlock(blocker_id=friend, blocked_user_id=uid))
        await db.commit()
    assert await write("넷") == []
    # One-directional, like the messages themselves.
    assert await write("다섯", friend) == [f"chat-{uid}"]
