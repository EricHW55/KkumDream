import asyncio
import logging
from datetime import UTC, datetime, timedelta
from time import monotonic

from sqlalchemy import case, func, select

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.models.ai_generation import AiGenerationJob, AiGenerationLog
from app.models.dream import Dream
from app.services.image_generation_service import (
    ImageServiceUnavailable,
    estimate_image_generation_cost,
    generate_image_url,
)
from app.services.push_service import send_dream_ready_push
from app.services.storage_service import store_generated_image

logger = logging.getLogger(__name__)

# Longer than any real generation, so a job that is still in progress is never requeued.
STALE_JOB_AGE = timedelta(minutes=15)
STALE_JOB_CHECK_SECONDS = 60
# A running worker takes a new job within seconds; one left this long needs the web process.
BACKUP_JOB_WAIT = timedelta(minutes=1)
BACKUP_CHECK_SECONDS = 30
# How long a card waits after each failed try. A short outage must not cost it its only picture.
RETRY_WAITS = {
    1: timedelta(minutes=1),
    2: timedelta(minutes=10),
    3: timedelta(hours=1),
    4: timedelta(hours=6),
}
# Every card would be refused alike, for example until someone tops up the credit.
SERVICE_RETRY_SECONDS = 300


async def recover_stale_jobs() -> None:
    """Requeue jobs whose worker died mid-run; fail them once attempts run out."""
    now = datetime.now(UTC)
    async with AsyncSessionLocal() as session:
        jobs = await session.scalars(
            select(AiGenerationJob)
            .where(
                AiGenerationJob.generation_type == "image",
                AiGenerationJob.status == "running",
                AiGenerationJob.updated_at < now - STALE_JOB_AGE,
            )
            .with_for_update(skip_locked=True)
        )
        for job in jobs.all():
            can_retry = job.attempt_count < job.max_attempts
            job.status = "pending" if can_retry else "failed"
            job.error_message = "Worker stopped before finishing"
            job.updated_at = now
            dream = await session.get(Dream, job.dream_id)
            if dream is not None:
                dream.image_status = "queued" if can_retry else "failed"
        await session.commit()


async def run_once(min_wait: timedelta = timedelta()) -> bool:
    async with AsyncSessionLocal() as session:
        job = await session.scalar(
            select(AiGenerationJob)
            .where(
                AiGenerationJob.generation_type == "image",
                AiGenerationJob.status == "pending",
                AiGenerationJob.attempt_count < AiGenerationJob.max_attempts,
                AiGenerationJob.updated_at
                <= func.now()
                - min_wait
                - case(RETRY_WAITS, value=AiGenerationJob.attempt_count, else_=timedelta()),
            )
            .order_by(AiGenerationJob.created_at)
            .limit(1)
            .with_for_update(skip_locked=True)
        )
        if job is None:
            return False

        dream = await session.get(Dream, job.dream_id)
        if dream is None:
            job.status = "failed"
            job.error_message = "Dream not found"
            await session.commit()
            return True

        job.status = "running"
        job.attempt_count += 1
        job.updated_at = datetime.now(UTC)
        dream.image_status = "generating"
        await session.commit()

        cost_estimate = None
        try:
            image_texture = (
                dream.design.get("image_texture")
                if isinstance(dream.design, dict)
                else None
            )
            source_url = await generate_image_url(dream.image_prompt, image_texture)
            cost_estimate = estimate_image_generation_cost(settings.replicate_image_model)
            image_url, thumbnail_url = await store_generated_image(dream.id, source_url)
            dream.image_url = image_url
            dream.thumbnail_url = thumbnail_url
            dream.image_status = "ready"
            job.status = "succeeded"
            session.add(
                AiGenerationLog(
                    user_id=job.user_id,
                    dream_id=dream.id,
                    model_name=settings.replicate_image_model,
                    generation_type="image",
                    cost_estimate=cost_estimate,
                    status="success",
                )
            )
        except (Exception, asyncio.CancelledError) as exc:
            # Fly stops a machine with SIGINT, which asyncio.run turns into a cancellation.
            # Neither that nor a refusing image service is the job's fault, so hand it back
            # without using up an attempt.
            stopped = isinstance(exc, asyncio.CancelledError)
            unavailable = isinstance(exc, ImageServiceUnavailable)
            if stopped or unavailable:
                job.attempt_count -= 1
            error_message = "Worker shut down before finishing" if stopped else str(exc)
            can_retry = job.attempt_count < job.max_attempts
            dream.image_status = "queued" if can_retry else "failed"
            job.status = "pending" if can_retry else "failed"
            job.error_message = error_message
            if unavailable:
                raise
            session.add(
                AiGenerationLog(
                    user_id=job.user_id,
                    dream_id=dream.id,
                    model_name=settings.replicate_image_model,
                    generation_type="image",
                    # Set when the image was paid for but could not be stored.
                    cost_estimate=cost_estimate,
                    status="failure",
                    error_message=error_message,
                )
            )
            if stopped:
                raise
        finally:
            job.updated_at = datetime.now(UTC)
            await session.commit()

        if job.status == "succeeded":
            try:
                await send_dream_ready_push(session, dream.giver_id, str(dream.id), dream.title)
            except Exception:  # noqa: BLE001
                # The image is already committed; a missed push must not look like a failed run.
                logger.exception("Failed to send dream_ready push")
        return True


async def _pause_for_image_service(exc: ImageServiceUnavailable) -> None:
    logger.error("Replicate refused an image; check its credit and API token: %s", exc)
    await asyncio.sleep(SERVICE_RETRY_SECONDS)


async def run_backup_once() -> bool:
    """Draw one picture the worker left waiting. Row locks keep the two from sharing a job."""
    await recover_stale_jobs()
    processed = await run_once(min_wait=BACKUP_JOB_WAIT)
    if processed:
        logger.warning("The web process took an image job; check that the image worker is running")
    return processed


async def run_image_backup_loop() -> None:
    """Runs in the web process, which Fly wakes on every visit. Nothing wakes the worker."""
    while True:
        try:
            processed = await run_backup_once()
        except ImageServiceUnavailable as exc:
            await _pause_for_image_service(exc)
            continue
        except Exception:  # noqa: BLE001
            logger.exception("Image backup check failed; retrying")
            processed = False
        if not processed:
            await asyncio.sleep(BACKUP_CHECK_SECONDS)


async def main() -> None:
    next_stale_check = 0.0
    while True:
        try:
            if monotonic() >= next_stale_check:
                next_stale_check = monotonic() + STALE_JOB_CHECK_SECONDS
                await recover_stale_jobs()
            processed = await run_once()
        except ImageServiceUnavailable as exc:
            await _pause_for_image_service(exc)
            continue
        except Exception:  # noqa: BLE001
            # A database blip must not stop the worker for good.
            logger.exception("Image worker iteration failed; retrying")
            processed = False
        if not processed:
            await asyncio.sleep(2)


if __name__ == "__main__":
    asyncio.run(main())
