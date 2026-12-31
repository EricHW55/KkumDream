"""Integration tests. Explicitly opt in on a disposable, migrated local database."""

import asyncio
import os
from datetime import UTC, datetime
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import delete
from sqlalchemy.engine import make_url

from app.core.config import settings
from app.core.database import AsyncSessionLocal, engine
from app.core.security import create_app_access_token
from app.main import create_app
from app.models import Dream, Group, GroupMember, User, UserBlock
from app.models.chat import ChatMessage
from app.models.safety import ContentReport

pytestmark = pytest.mark.skipif(
    os.getenv("KD_TEST_DB") != "disposable"
    or make_url(settings.database_url).host != "127.0.0.1"
    or not settings.is_local,
    reason="requires disposable local Postgres",
)


def auth(uid):
    return {"Authorization": "Bearer " + create_app_access_token(uid)}


@pytest.fixture
async def people():
    a, b, outsider, room, card = (uuid4() for _ in range(5))
    async with AsyncSessionLocal() as db:
        for uid in [a, b, outsider]:
            db.add(User(id=uid, nickname="친구", provider="mock", provider_user_id=str(uid)))
        await db.flush()
        db.add(Group(id=room, name="테스트", invite_code=room.hex[:15], owner_id=a))
        await db.flush()
        for uid in [a, b]:
            db.add(GroupMember(group_id=room, user_id=uid))
        db.add(
            Dream(
                id=card,
                giver_id=a,
                receiver_id=b,
                title="moon",
                raw_input="secret",
                private_postscript="private",
                short_message="hello",
                summary="summary",
                story="story",
                image_prompt="prompt",
                main_mood="별",
                status="given",
                given_at=datetime.now(UTC),
            )
        )
        await db.commit()
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=create_app()), base_url="http://local/api/v1/"
    ) as client:
        yield client, a, b, outsider, f"rooms/g:{room}", card
    await engine.dispose()


async def test_private_favorites(people):
    c, a, b, outsider, _, card = people
    url = f"dreams/{card}/favorite"
    assert (await c.put(url, headers=auth(outsider))).status_code == 404
    assert (await c.put(f"dreams/{uuid4()}/favorite", headers=auth(a))).status_code == 404
    results = await asyncio.gather(*(c.put(url, headers=auth(a)) for _ in range(3)))
    assert all(r.is_success for r in results)
    assert (await c.get("dreams/favorites", headers=auth(a))).json() == [str(card)]
    assert (await c.get("dreams/favorites", headers=auth(b))).json() == []
    assert (await c.put(url, headers=auth(b))).is_success
    assert (await c.get("dreams/collection?box=inbox", headers=auth(b))).json()[0]["id"] == str(
        card
    )
    assert (await c.delete(url, headers=auth(a))).is_success
    assert (await c.get("dreams/favorites", headers=auth(a))).json() == []
    async with AsyncSessionLocal() as db:
        db.add(UserBlock(blocker_id=b, blocked_user_id=a))
        await db.commit()
    assert (await c.get("dreams/favorites", headers=auth(b))).json() == []
    assert (await c.put(url, headers=auth(b))).status_code == 404


async def test_profile_requires_both_members_and_explicit_owned_cards(people):
    c, a, b, outsider, room, card = people
    url = f"{room}/profiles/{a}"
    data = {"bio": "별", "dreamIds": [str(card)]}
    assert (await c.get(url, headers=auth(b))).json()["cards"] == []
    assert (await c.put("profiles/me", json=data, headers=auth(b))).status_code == 404
    assert (
        await c.put("profiles/me", json={**data, "dreamIds": [str(card)] * 4}, headers=auth(a))
    ).status_code == 422
    assert (await c.put("profiles/me", json=data, headers=auth(a))).is_success
    assert (await c.get(url, headers=auth(outsider))).status_code == 403
    profile = (await c.get(url, headers=auth(b))).json()
    assert set(profile) == {"nickname", "profileImageUrl", "bio", "hasPass", "cards"}
    assert set(profile["cards"][0]) == {"id", "title", "imageUrl", "thumbnailUrl", "design"}
    assert profile["cards"][0]["title"] == "moon"
    async with AsyncSessionLocal() as db:
        (await db.get(Dream, card)).hidden_at = datetime.now(UTC)
        await db.commit()
    assert (await c.get(url, headers=auth(b))).json()["cards"] == []
    assert (await c.put("profiles/me", json=data, headers=auth(a))).status_code == 404
    async with AsyncSessionLocal() as db:
        db.add(UserBlock(blocker_id=a, blocked_user_id=b))
        await db.commit()
    # Shadow block: only the blocker loses access; the blocked person sees no change.
    assert (await c.get(f"{room}/profiles/{b}", headers=auth(a))).status_code == 404
    assert (await c.get(url, headers=auth(b))).is_success


async def test_chat_access_order_retry_read_and_moderation(people):
    c, a, b, outsider, room, _ = people
    url = room + "/chat"
    msg = {"clientId": str(uuid4()), "content": " 첫 꿈 "}
    assert (await c.get(url, headers=auth(outsider))).status_code == 403
    assert (await c.post(url, json=msg, headers=auth(outsider))).status_code == 403
    for content in [" ", "a" * 301]:
        assert (
            await c.post(url, json={**msg, "content": content}, headers=auth(a))
        ).status_code == 422
    results = await asyncio.gather(*(c.post(url, json=msg, headers=auth(a)) for _ in range(3)))
    assert len({r.json()["id"] for r in results}) == 1
    first = results[0].json()
    assert first["content"] == "첫 꿈"
    more = await asyncio.gather(
        *(
            c.post(url, json={"clientId": str(uuid4()), "content": str(n)}, headers=auth(a))
            for n in range(4)
        )
    )
    assert all(r.is_success for r in more)
    page = (await c.get(url + "?limit=2", headers=auth(b))).json()
    assert len(page) == 2 and page[0]["seq"] > page[1]["seq"]
    old = (await c.get(url + "?before=" + str(page[-1]["seq"]), headers=auth(b))).json()
    assert len(old) == 3 and old[-1]["id"] == first["id"]
    new = (await c.get(url + "?after=" + str(first["seq"]), headers=auth(b))).json()
    assert len(new) == 4 and new[-1]["id"] == page[0]["id"]
    assert (await c.get("rooms", headers=auth(b))).json()[0]["chatUnread"]
    assert (await c.put(url + "/read/" + str(page[0]["seq"]), headers=auth(b))).is_success
    assert not (await c.get("rooms", headers=auth(b))).json()[0]["chatUnread"]
    report = {
        "targetType": "chat",
        "targetId": first["id"],
        "reportedUserId": str(outsider),
        "reason": "spam",
    }
    assert (await c.post("safety/reports", json=report, headers=auth(outsider))).status_code == 404
    assert (await c.post("safety/reports", json=report, headers=auth(b))).json()[
        "reportedUserId"
    ] == str(a)
    assert (
        await c.post(url, json={**msg, "clientId": str(uuid4())}, headers=auth(a))
    ).status_code == 429
    assert (
        await c.post("safety/blocks", json={"blockedUserId": str(a)}, headers=auth(b))
    ).is_success
    assert (await c.get(url, headers=auth(b))).json() == []
    assert (await c.delete(room, headers=auth(b))).is_success
    assert (await c.get(url, headers=auth(b))).status_code == 403
    assert (await c.post(url, json=msg, headers=auth(b))).status_code == 403


async def test_chat_block_is_one_directional_and_reversible(people):
    c, a, b, _, room, _ = people
    url = room + "/chat"

    async def say(uid, content):
        body = {"clientId": str(uuid4()), "content": content}
        assert (await c.post(url, json=body, headers=auth(uid))).is_success

    async def seen(uid):
        return [m["content"] for m in (await c.get(url, headers=auth(uid))).json()]

    async def unread(uid):
        return (await c.get("rooms", headers=auth(uid))).json()[0]["chatUnread"]

    await say(a, "a1")
    await say(b, "b1")
    blocked = await c.post("safety/blocks", json={"blockedUserId": str(b)}, headers=auth(a))
    assert blocked.is_success
    await say(b, "b2")
    assert await seen(a) == ["a1"]
    assert not await unread(a)
    await say(a, "a2")
    assert await seen(b) == ["a2", "b2", "b1", "a1"]
    assert await unread(b)
    assert (await c.delete(f"safety/blocks/{b}", headers=auth(a))).is_success
    assert await seen(a) == ["a2", "b2", "b1", "a1"]


async def test_only_the_sender_edits_or_deletes_a_message(people):
    c, a, b, outsider, room, _ = people
    url = room + "/chat"
    sent = (
        await c.post(url, json={"clientId": str(uuid4()), "content": "첫 꿈"}, headers=auth(a))
    ).json()
    message = f"{url}/{sent['id']}"
    edit = {"content": " 고친 꿈 "}
    for uid, status in [(b, 404), (outsider, 403)]:
        assert (await c.patch(message, json=edit, headers=auth(uid))).status_code == status
        assert (await c.delete(message, headers=auth(uid))).status_code == status
    for content in [" ", "a" * 301, "\n".join("a" * 10)]:
        bad = await c.patch(message, json={"content": content}, headers=auth(a))
        assert bad.status_code == 422
    # The place in the conversation stays.
    edited = (await c.patch(message, json=edit, headers=auth(a))).json()
    assert edited == {**sent, "content": "고친 꿈"}
    assert [m["content"] for m in (await c.get(url, headers=auth(b))).json()] == ["고친 꿈"]
    assert (await c.delete(message, headers=auth(a))).status_code == 204
    assert (await c.get(url, headers=auth(b))).json() == []
    assert not (await c.get("rooms", headers=auth(b))).json()[0]["chatUnread"]
    assert (await c.delete(message, headers=auth(a))).status_code == 404
    assert (await c.patch(message, json=edit, headers=auth(a))).status_code == 404


async def test_a_report_keeps_the_message_as_it_was(people, monkeypatch):
    from app.services.user_service import delete_user_account

    # The sender cannot change a message that is already hidden.
    monkeypatch.setattr(settings, "report_auto_hide_threshold", 0)
    c, a, b, _, room, _ = people
    url = room + "/chat"
    sent = (
        await c.post(url, json={"clientId": str(uuid4()), "content": "나쁜 말"}, headers=auth(a))
    ).json()
    report = {"targetType": "chat", "targetId": sent["id"], "reason": "harassment"}
    report_id = (await c.post("safety/reports", json=report, headers=auth(b))).json()["id"]
    message = f"{url}/{sent['id']}"
    assert (await c.patch(message, json={"content": "고운 말"}, headers=auth(a))).is_success
    assert (await c.delete(message, headers=auth(a))).is_success
    async with AsyncSessionLocal() as db:
        assert "나쁜 말" in (await db.get(ContentReport, UUID(report_id))).detail
        await delete_user_account(db, a)
    async with AsyncSessionLocal() as db:
        assert (await db.get(ContentReport, UUID(report_id))).detail is None


async def test_socket_notifies_after_commit_and_revokes_on_leave(people, monkeypatch):
    c, a, b, _, room, _ = people
    monkeypatch.setattr(settings, "chat_listen_url", settings.database_url, raising=False)
    inbox, outbox = asyncio.Queue(), asyncio.Queue()
    scope = {
        "type": "websocket",
        "path": "/api/v1/" + room + "/chat/live",
        "scheme": "ws",
        "headers": [],
        "query_string": b"",
        "subprotocols": [],
    }
    task = asyncio.create_task(create_app()(scope, inbox.get, outbox.put))

    async def event():
        return await asyncio.wait_for(outbox.get(), 5)

    try:
        await inbox.put({"type": "websocket.connect"})
        assert (await event())["type"] == "websocket.accept"
        await inbox.put({"type": "websocket.receive", "text": create_app_access_token(b)})
        assert (await event())["text"] == "reset"
        msg = {"content": "private", "clientId": str(uuid4())}
        assert (await c.post(room + "/chat", json=msg, headers=auth(a))).is_success
        assert (await event())["text"] == "new"
        assert (await c.delete(room, headers=auth(b))).is_success
        assert (await event())["code"] == 4403
    finally:
        await inbox.put({"type": "websocket.disconnect", "code": 1000})
        await asyncio.wait_for(task, 5)


async def test_mock_generation_give_read_and_single_queued_job(people, monkeypatch):
    from unittest.mock import AsyncMock

    from sqlalchemy import select

    from app.models import AiGenerationJob
    from app.services import dream_service

    c, a, b, outsider, room, _ = people
    monkeypatch.setattr(settings, "ai_mock_mode", True)
    monkeypatch.setattr(dream_service, "send_dream_given_push", AsyncMock())
    draft = await c.post("dreams/draft", json={"rawInput": "별이 비처럼 내렸다"}, headers=auth(a))
    assert draft.is_success
    did = draft.json()["id"]
    assert (await c.put(f"dreams/{did}/favorite", headers=auth(a))).status_code == 404
    assert (
        await c.put("profiles/me", json={"bio": "", "dreamIds": [did]}, headers=auth(a))
    ).status_code == 404
    target = {"receiverId": str(b), "groupIds": [room.split(":")[1]]}
    assert (await c.post(f"dreams/{did}/give", json=target, headers=auth(a))).status_code == 202
    assert (await c.post(f"dreams/{did}/give", json=target, headers=auth(a))).status_code == 400
    assert (await c.get(f"dreams/{did}", headers=auth(outsider))).status_code in (403, 404)
    assert (await c.post(f"dreams/{did}/read", headers=auth(b))).json()["status"] == "opened"
    details = (await c.get("rooms", headers=auth(b))).json()[0]
    assert details["latestDreamId"] == did and details["todayGiverIds"] == [str(a)]
    async with AsyncSessionLocal() as db:
        assert list(
            await db.scalars(select(AiGenerationJob.status).where(AiGenerationJob.dream_id == did))
        ) == ["pending"]


async def test_chat_moderation_and_account_erasure(people, monkeypatch):
    from app.schemas.safety import AdminModerationActionCreate
    from app.services.safety_service import apply_admin_moderation_action
    from app.services.user_service import delete_user_account

    c, a, b, _, room, card = people
    monkeypatch.setattr(settings, "report_auto_hide_threshold", 1)
    monkeypatch.setattr(settings, "auth_mock_user_id", None)
    assert (await c.get(room + "/chat")).status_code == 401
    assert (await c.get("profiles/me")).status_code == 401
    assert (await c.get("dreams/favorites")).status_code == 401
    msg = (
        await c.post(
            room + "/chat", json={"clientId": str(uuid4()), "content": "잠깐"}, headers=auth(a)
        )
    ).json()
    report = {"targetType": "chat", "targetId": msg["id"], "reason": "inappropriate"}
    result = await c.post("safety/reports", json=report, headers=auth(b))
    assert result.is_success
    assert (await c.get(room + "/chat", headers=auth(b))).json() == []
    async with AsyncSessionLocal() as db:
        await apply_admin_moderation_action(
            db, AdminModerationActionCreate(report_id=result.json()["id"], action="restore_chat")
        )
    assert len((await c.get(room + "/chat", headers=auth(b))).json()) == 1
    assert (
        await c.put("profiles/me", json={"bio": "달", "dreamIds": [str(card)]}, headers=auth(a))
    ).is_success
    assert (await c.put(f"dreams/{card}/favorite", headers=auth(a))).is_success
    async with AsyncSessionLocal() as db:
        await delete_user_account(db, a)
    assert (await c.get(room + "/chat", headers=auth(b))).json() == []
    assert (await c.get(room + "/chat", headers=auth(a))).status_code == 401
    assert (await c.get(f"{room}/profiles/{a}", headers=auth(b))).status_code == 403


async def test_join_and_update_preserve_unread_and_member_fields(people):
    c, a, b, _, _, _ = people
    room = (await c.post("rooms", json={"name": "별"}, headers=auth(a))).json()
    path = "rooms/" + room["roomId"]
    invite = {"inviteCode": room["inviteCode"]}
    joined = (await c.post("rooms/join", json=invite, headers=auth(b))).json()
    assert set(joined["memberIds"]) == {str(a), str(b)}
    msg = {"clientId": str(uuid4()), "content": "안녕"}
    assert (await c.post(path + "/chat", json=msg, headers=auth(b))).is_success
    renamed = (await c.patch(path, json={"name": "달"}, headers=auth(a))).json()
    assert renamed["title"] == "달"
    assert renamed["chatUnread"]


async def test_owner_leaving_while_others_chat_does_not_deadlock(people):
    c, a, b, _, _, _ = people
    for _ in range(12):
        room = (await c.post("rooms", json={"name": "별"}, headers=auth(a))).json()
        path = "rooms/" + room["roomId"]
        await c.post("rooms/join", json={"inviteCode": room["inviteCode"]}, headers=auth(b))
        async with AsyncSessionLocal() as db:
            await db.execute(delete(ChatMessage).where(ChatMessage.sender_id.in_([a, b])))
            await db.commit()
        message = {"clientId": str(uuid4()), "content": "안녕"}
        results = await asyncio.gather(
            c.post(path + "/chat", json=message, headers=auth(b)),
            c.post(path + "/chat", json=message, headers=auth(a)),
            c.delete(path, headers=auth(a)),
        )
        assert results[0].is_success
        assert results[1].status_code in (200, 403)
        assert results[2].is_success


async def test_account_with_a_draft_can_be_deleted(people, monkeypatch):
    c, a, *_ = people
    monkeypatch.setattr(settings, "ai_mock_mode", True)
    draft = await c.post("dreams/draft", json={"rawInput": "바다 위를 걸었다"}, headers=auth(a))
    assert draft.is_success
    assert (await c.delete("auth/me", headers=auth(a))).status_code == 204


async def test_only_one_person_can_claim_a_shared_card(people, monkeypatch):
    from unittest.mock import AsyncMock

    from app.models.dream import DreamClaimToken
    from app.services import dream_service

    c, _, b, outsider, _, card = people
    monkeypatch.setattr(dream_service, "send_dream_claimed_push", AsyncMock())

    async def slow_block_check(*_):
        # Keeps the first claim open long enough for the second one to overlap it.
        await asyncio.sleep(0.3)
        return False

    monkeypatch.setattr(dream_service, "is_blocked_between", slow_block_check)
    token = uuid4().hex
    async with AsyncSessionLocal() as db:
        dream = await db.get(Dream, card)
        dream.receiver_id, dream.receiver_label = None, "친구"
        db.add(DreamClaimToken(dream_id=card, token=token))
        await db.commit()
    results = await asyncio.gather(
        *(c.post("dreams/claim", json={"token": token}, headers=auth(u)) for u in (b, outsider))
    )
    assert sorted(r.status_code for r in results) == [200, 409]
