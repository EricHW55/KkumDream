"""The queue rules need real Postgres rows; see test_social.py for the opt-in."""

import asyncio
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import delete, select

from app.core.database import AsyncSessionLocal, engine
from app.models import AiGenerationJob, AiGenerationLog, Dream, User
from app.services.image_generation_service import ImageServiceUnavailable
from app.workers import image_worker
from tests.test_social import pytestmark  # noqa: F401


@pytest.fixture
async def queue(monkeypatch):
    monkeypatch.setattr(image_worker, "generate_image_url", AsyncMock(return_value="https://x/i"))
    monkeypatch.setattr(image_worker, "store_generated_image", AsyncMock(return_value=("c", "t")))
    monkeypatch.setattr(image_worker, "send_dream_ready_push", AsyncMock())

    created = []

    async def add(status="pending", attempts=0, age=timedelta()):
        uid, did = uuid4(), uuid4()
        created.append(did)
        async with AsyncSessionLocal() as db:
            db.add(User(id=uid, nickname="a", provider="mock", provider_user_id=str(uid)))
            await db.flush()
            db.add(
                Dream(
                    id=did,
                    giver_id=uid,
                    receiver_label="b",
                    title="t",
                    raw_input="r",
                    short_message="m",
                    summary="s",
                    story="s",
                    image_prompt="p",
                    main_mood="몽환",
                    status="given",
                    image_status="generating" if status == "running" else "queued",
                )
            )
            await db.flush()
            db.add(
                AiGenerationJob(
                    user_id=uid,
                    dream_id=did,
                    generation_type="image",
                    status=status,
                    attempt_count=attempts,
                    # Oldest first, so jobs from other test files never run ahead of this one.
                    created_at=datetime(2020, 1, 1, tzinfo=UTC),
                    updated_at=datetime.now(UTC) - age,
                )
            )
            await db.commit()
        return did

    async def state(did):
        async with AsyncSessionLocal() as db:
            job = await db.scalar(select(AiGenerationJob).where(AiGenerationJob.dream_id == did))
            logs = await db.scalars(
                select(AiGenerationLog.cost_estimate)
                .where(AiGenerationLog.dream_id == did)
                .order_by(AiGenerationLog.created_at)
            )
            dream = await db.get(Dream, did)
            costs = [None if cost is None else float(cost) for cost in logs]
            return job.status, job.attempt_count, dream.image_status, costs

    yield add, state
    # A job left pending would be picked up by the next run on the same database.
    async with AsyncSessionLocal() as db:
        await db.execute(delete(AiGenerationJob).where(AiGenerationJob.dream_id.in_(created)))
        await db.commit()
    await engine.dispose()


async def test_success_stores_urls_and_cost(queue):
    add, state = queue
    did = await add()
    assert await image_worker.run_once()
    assert await state(did) == ("succeeded", 1, "ready", [0.003])


async def test_giver_is_notified_only_after_the_image_is_committed(queue):
    add, state = queue
    seen = []

    async def push(session, giver_id, dream_id, title):
        # A separate connection only sees what is already committed.
        async with AsyncSessionLocal() as db:
            dream = await db.get(Dream, UUID(dream_id))
            seen.append((dream.giver_id == giver_id, dream.image_status, title))
        raise RuntimeError("FCM down")

    image_worker.send_dream_ready_push.side_effect = push
    did = await add()
    assert await image_worker.run_once()
    assert seen == [(True, "ready", "t")]
    assert await state(did) == ("succeeded", 1, "ready", [0.003])


async def test_storage_failure_records_cost_and_stays_queued_until_the_last_attempt(queue):
    add, state = queue
    image_worker.store_generated_image.side_effect = RuntimeError("R2 down")
    did = await add()
    assert await image_worker.run_once()
    assert await state(did) == ("pending", 1, "queued", [0.003])
    last = await add(attempts=4, age=timedelta(days=1))
    assert await image_worker.run_once()
    assert await state(last) == ("failed", 5, "failed", [0.003])


@pytest.mark.parametrize(
    ("tries", "too_soon", "due"),
    [(1, 0, 2), (2, 9, 11), (3, 59, 61), (4, 359, 361)],
)
async def test_a_failed_card_waits_longer_before_each_new_try(queue, tries, too_soon, due):
    add, state = queue
    early = await add(attempts=tries, age=timedelta(minutes=too_soon))
    await image_worker.run_once()
    assert await state(early) == ("pending", tries, "queued", [])
    ready = await add(attempts=tries, age=timedelta(minutes=due))
    assert await image_worker.run_once()
    assert await state(ready) == ("succeeded", tries + 1, "ready", [0.003])


async def test_a_card_waiting_to_be_retried_does_not_hold_up_the_next_one(queue):
    add, state = queue
    image_worker.generate_image_url.side_effect = [httpx.ConnectError("no route"), "https://x/i"]
    first, second = await add(), await add()
    assert await image_worker.run_once() and await image_worker.run_once()
    states = [await state(did) for did in (first, second)]
    assert sorted(s[:3] for s in states) == [("pending", 1, "queued"), ("succeeded", 1, "ready")]


async def test_generation_failure_records_no_cost(queue):
    add, state = queue
    image_worker.generate_image_url.side_effect = RuntimeError("Replicate down")
    did = await add(attempts=4, age=timedelta(days=1))
    assert await image_worker.run_once()
    assert await state(did) == ("failed", 5, "failed", [None])
    image_worker.send_dream_ready_push.assert_not_awaited()


@pytest.mark.parametrize(
    ("step", "costs"),
    [("generate_image_url", [None]), ("store_generated_image", [0.003])],
)
async def test_shutdown_requeues_the_job_without_using_up_its_last_attempt(queue, step, costs):
    add, state = queue
    started = asyncio.Event()

    async def hang(*_):
        started.set()
        await asyncio.Event().wait()

    getattr(image_worker, step).side_effect = hang
    did = await add(attempts=4, age=timedelta(days=1))
    # asyncio.run turns the SIGINT sent by Fly into a cancellation like this one.
    run = asyncio.create_task(image_worker.run_once())
    await asyncio.wait_for(started.wait(), 5)
    run.cancel()
    with pytest.raises(asyncio.CancelledError):
        await run
    assert await state(did) == ("pending", 4, "queued", costs)


@pytest.mark.parametrize(
    ("attempts", "age_minutes", "expected"),
    [
        (1, 20, ("pending", 1, "queued", [])),
        (5, 20, ("failed", 5, "failed", [])),
        (1, 1, ("running", 1, "generating", [])),
    ],
)
async def test_only_abandoned_jobs_are_recovered(queue, attempts, age_minutes, expected):
    add, state = queue
    did = await add("running", attempts, timedelta(minutes=age_minutes))
    await image_worker.recover_stale_jobs()
    assert await state(did) == expected



@pytest.mark.parametrize(
    ("waited_minutes", "expected"),
    [
        # A running worker takes a new job within seconds, so leave it alone.
        (0, ("pending", 0, "queued", [])),
        (2, ("succeeded", 1, "ready", [0.003])),
    ],
)
async def test_web_draws_only_what_the_worker_left_waiting(queue, waited_minutes, expected):
    add, state = queue
    did = await add(age=timedelta(minutes=waited_minutes))
    assert await image_worker.run_backup_once() is (expected[0] == "succeeded")
    assert await state(did) == expected


async def test_web_finishes_a_job_whose_worker_died_midway(queue):
    add, state = queue
    did = await add("running", 1, timedelta(minutes=20))
    await image_worker.run_backup_once()
    assert (await state(did))[0] == "pending"


async def test_a_card_waits_for_credit_and_is_drawn_after_a_top_up(queue):
    add, state = queue
    image_worker.generate_image_url.side_effect = ImageServiceUnavailable("no credit")
    did = await add()
    for _ in range(6):
        with pytest.raises(ImageServiceUnavailable):
            await image_worker.run_once()
    # Nothing was made, so nothing is logged and no attempt is used up.
    assert await state(did) == ("pending", 0, "queued", [])

    image_worker.generate_image_url.side_effect = None
    assert await image_worker.run_once()
    assert (await state(did))[:3] == ("succeeded", 1, "ready")


@pytest.mark.parametrize("loop", ["main", "run_image_backup_loop"])
async def test_loops_pause_while_the_image_service_refuses_work(monkeypatch, loop):
    monkeypatch.setattr(image_worker, "recover_stale_jobs", AsyncMock())
    monkeypatch.setattr(
        image_worker, "run_once", AsyncMock(side_effect=ImageServiceUnavailable("no credit"))
    )
    sleep = AsyncMock(side_effect=asyncio.CancelledError)
    monkeypatch.setattr(image_worker.asyncio, "sleep", sleep)
    with pytest.raises(asyncio.CancelledError):
        await getattr(image_worker, loop)()
    sleep.assert_awaited_once_with(image_worker.SERVICE_RETRY_SECONDS)
