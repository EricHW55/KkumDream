"""Reports run against real Postgres rows; see test_social.py for the opt-in."""

from types import SimpleNamespace
from unittest.mock import Mock
from uuid import uuid4

import pytest
from firebase_admin import messaging

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.models import DeviceToken, Dream, DreamGroup, GroupMember, User
from app.services import push_service
from tests.test_social import auth, people, pytestmark  # noqa: F401


@pytest.fixture
def pushes(monkeypatch):
    sent = []

    def send_each(messages):
        sent.extend(messages)
        ok = SimpleNamespace(success=True, exception=None)
        return SimpleNamespace(responses=[ok] * len(messages))

    monkeypatch.setattr(push_service, "initialize_firebase", lambda: True)
    monkeypatch.setattr(messaging, "send_each", Mock(side_effect=send_each))
    return sent


async def join(room, count):
    """Add new members to the room and return their ids."""
    members = [uuid4() for _ in range(count)]
    async with AsyncSessionLocal() as db:
        for uid in members:
            db.add(User(id=uid, nickname="친구", provider="mock", provider_user_id=str(uid)))
        await db.flush()
        for uid in members:
            db.add(GroupMember(group_id=room.removeprefix("rooms/g:"), user_id=uid))
        await db.commit()
    return members


async def report(client, uid, kind, target):
    body = {"targetType": kind, "targetId": str(target), "reason": "inappropriate"}
    response = await client.post("safety/reports", json=body, headers=auth(uid))
    assert response.is_success


async def say(client, room, uid):
    body = {"clientId": str(uuid4()), "content": "말"}
    return (await client.post(room + "/chat", json=body, headers=auth(uid))).json()["id"]


@pytest.mark.parametrize(("newcomers", "needed"), [(0, 1), (1, 2), (3, 3), (12, 5)])
async def test_a_message_is_hidden_once_most_of_its_readers_report_it(
    people, newcomers, needed  # noqa: F811
):
    c, a, b, _, room, _ = people
    readers = [b, *await join(room, newcomers)]
    message = await say(c, room, a)
    for nth, uid in enumerate(readers[:needed], start=1):
        await report(c, uid, "chat", message)
        seen = (await c.get(room + "/chat", headers=auth(a))).json()
        assert (seen == []) is (nth == needed), nth


async def test_a_card_counts_its_receiver_and_the_members_of_its_rooms(people):  # noqa: F811
    c, a, b, outsider, room, card = people
    async with AsyncSessionLocal() as db:
        db.add(DreamGroup(dream_id=card, group_id=room.removeprefix("rooms/g:")))
        await db.commit()
    third, _ = await join(room, 2)

    async def hidden():
        async with AsyncSessionLocal() as db:
            return (await db.get(Dream, card)).hidden_at is not None

    # Someone who cannot open the card has no say in hiding it.
    await report(c, outsider, "dream", card)
    await report(c, b, "dream", card)
    assert not await hidden()
    await report(c, third, "dream", card)
    assert await hidden()


async def test_a_comment_is_hidden_by_the_only_other_reader(people):  # noqa: F811
    c, a, b, _, _, card = people
    url = f"dreams/{card}/comments"
    sent = await c.post(url, json={"content": "나쁜 말"}, headers=auth(b))
    await report(c, a, "comment", sent.json()["id"])
    assert [x["isHidden"] for x in (await c.get(url, headers=auth(a))).json()] == [True]


async def test_the_operator_is_told_about_a_report_without_its_content(
    people, pushes, monkeypatch  # noqa: F811
):
    c, a, b, outsider, room, _ = people
    monkeypatch.setattr(settings, "app_support_email", f"{outsider}@example.com")
    phone, others = f"phone-{outsider}", f"phone-{a}"
    async with AsyncSessionLocal() as db:
        (await db.get(User, outsider)).email = f"{outsider}@Example.com"
        # Every kind of notification for users is switched off on this phone.
        db.add(
            DeviceToken(user_id=outsider, platform="android", token=phone, notification_types=[])
        )
        db.add(DeviceToken(user_id=a, platform="android", token=others))
        await db.commit()
    message = await say(c, room, a)
    pushes.clear()
    await report(c, b, "chat", message)
    assert [m.token for m in pushes] == [phone]
    note = pushes[0].notification
    assert note.title == "새 신고가 들어왔어요"
    assert note.body == "채팅 메시지 신고예요. 24시간 안에 신고 관리 페이지에서 확인해 주세요."
    # A flood of reports leaves one notification on the phone.
    assert pushes[0].android.notification.tag == "content_report"
