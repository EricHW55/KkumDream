import asyncio
import logging
from functools import lru_cache
from io import BytesIO
from uuid import UUID, uuid4

import boto3
import httpx
from botocore.exceptions import BotoCoreError, ClientError
from PIL import Image

from app.core.config import settings

logger = logging.getLogger(__name__)


async def store_generated_image(dream_id: UUID, source_url: str) -> tuple[str, str]:
    if source_url.startswith("mock://"):
        return (
            f"{settings.r2_public_base_url}/dreams/{dream_id}/card.webp",
            f"{settings.r2_public_base_url}/dreams/{dream_id}/thumb.webp",
        )

    async with httpx.AsyncClient(timeout=60) as client:
        response = await client.get(source_url)
        response.raise_for_status()
        image_bytes = response.content

    card_bytes = await asyncio.to_thread(_to_webp, image_bytes, 1024, 90)
    thumb_bytes = await asyncio.to_thread(_to_webp, image_bytes, 320, 86)

    card_key = f"dreams/{dream_id}/card.webp"
    thumb_key = f"dreams/{dream_id}/thumb.webp"
    await asyncio.to_thread(_upload, card_key, card_bytes)
    await asyncio.to_thread(_upload, thumb_key, thumb_bytes)
    return (
        f"{settings.r2_public_base_url}/{card_key}",
        f"{settings.r2_public_base_url}/{thumb_key}",
    )


async def store_profile_image(user_id: UUID, image_bytes: bytes) -> str:
    avatar_bytes = await asyncio.to_thread(_to_webp, image_bytes, 512, 90)
    avatar_key = f"profiles/{user_id}/avatar/{uuid4().hex}.webp"
    await asyncio.to_thread(_upload, avatar_key, avatar_bytes)
    return f"{settings.r2_public_base_url}/{avatar_key}"


async def delete_profile_image(
    user_id: UUID, image_url: str | None, keep_url: str | None = None
) -> None:
    if not image_url or image_url == keep_url:
        return
    await asyncio.to_thread(_delete_profile_image, user_id, image_url, keep_url)


async def delete_all_profile_images(user_id: UUID) -> None:
    await asyncio.to_thread(_delete_all_profile_images, user_id)


async def store_front_preview(
    dream_id: UUID,
    version: int,
    image_bytes: bytes,
    content_hash: str | None = None,
    prune_old_versions: bool = False,
) -> str:
    # The client uploads a flattened PNG of the card front (with a transparent
    # margin so the baked shadow is preserved). Transcode to alpha-aware WebP at
    # list resolution and store it under a versioned key.
    preview_bytes = await asyncio.to_thread(_to_webp, image_bytes, 800, 88, True)
    key = f"dreams/{dream_id}/front-preview-v{version}.webp"
    await asyncio.to_thread(_upload, key, preview_bytes)
    # Best-effort: after a version bump, drop this dream's older previews so they
    # don't pile up in R2. Same-version re-bakes overwrite the key, so they skip
    # the extra list request.
    if prune_old_versions:
        await asyncio.to_thread(_delete_other_front_previews, dream_id, key)
    # The object is served with an immutable, year-long cache, and a re-bake
    # overwrites the same versioned key — so append the content hash as a cache
    # key. When the card's data changes the hash changes, yielding a fresh URL
    # the CDN/clients refetch, while identical content keeps a stable URL.
    url = f"{settings.r2_public_base_url}/{key}"
    if content_hash:
        url = f"{url}?h={content_hash}"
    return url


def _to_webp(source: bytes, size: int, quality: int, keep_alpha: bool = False) -> bytes:
    with Image.open(BytesIO(source)) as image:
        image = image.convert("RGBA" if keep_alpha else "RGB")
        image.thumbnail((size, size))
        output = BytesIO()
        save_kwargs: dict[str, object] = {
            "format": "WEBP",
            "quality": quality,
            "method": 6,
        }
        if keep_alpha:
            # The card front preview is RGB illustration + a soft drop shadow in
            # the alpha channel. Lossy WebP crushes that faint alpha gradient, so
            # the shadow halo gets eaten. Keep RGB lossy (the illustration stays
            # small) but make the alpha near-lossless and preserve transparent
            # pixels so the soft shadow survives, at a small size cost.
            save_kwargs["alpha_quality"] = 100
            save_kwargs["exact"] = True
        image.save(output, **save_kwargs)
        return output.getvalue()


@lru_cache(maxsize=1)
def _r2_client():
    if not all(
        [
            settings.r2_endpoint_url,
            settings.r2_access_key_id,
            settings.r2_secret_access_key,
            settings.r2_bucket,
        ]
    ):
        raise RuntimeError("Cloudflare R2 is not configured")

    return boto3.client(
        "s3",
        endpoint_url=settings.r2_endpoint_url,
        aws_access_key_id=settings.r2_access_key_id,
        aws_secret_access_key=settings.r2_secret_access_key,
    )


def _upload(key: str, body: bytes) -> None:
    client = _r2_client()
    client.put_object(
        Bucket=settings.r2_bucket,
        Key=key,
        Body=body,
        ContentType="image/webp",
        CacheControl="public, max-age=31536000, immutable",
    )


def _delete_profile_image(user_id: UUID, image_url: str, keep_url: str | None = None) -> None:
    try:
        key = _key_from_public_url(image_url)
        keep_key = _key_from_public_url(keep_url) if keep_url else None
        # Users can set their image URL to anything, including someone else's file.
        if key is None or key == keep_key or not key.startswith(f"profiles/{user_id}/"):
            return
        client = _r2_client()
        client.delete_object(Bucket=settings.r2_bucket, Key=key)
    except (BotoCoreError, ClientError, RuntimeError):
        # Old profile images are cleanup-only; a failed delete should not break
        # an otherwise successful profile update.
        pass


def _delete_all_profile_images(user_id: UUID) -> None:
    """Delete by folder, not by saved URL, so files left by earlier changes go too."""
    try:
        client = _r2_client()
        response = client.list_objects_v2(
            Bucket=settings.r2_bucket, Prefix=f"profiles/{user_id}/"
        )
        stored = [{"Key": obj["Key"]} for obj in response.get("Contents", [])]
        if not stored:
            return
        result = client.delete_objects(
            Bucket=settings.r2_bucket, Delete={"Objects": stored, "Quiet": True}
        )
        if result.get("Errors"):
            logger.warning("Some profile images of deleted user %s remain", user_id)
    except (BotoCoreError, ClientError, RuntimeError):
        # The account is already deleted; the log tells us which folder to clean up.
        logger.warning("Could not delete profile images of user %s", user_id, exc_info=True)


def _key_from_public_url(image_url: str | None) -> str | None:
    if not image_url:
        return None
    base_url = f"{settings.r2_public_base_url.rstrip('/')}/"
    if not image_url.startswith(base_url):
        return None
    key = image_url[len(base_url) :].split("?", 1)[0]
    if not key.startswith("profiles/"):
        return None
    return key


def _delete_other_front_previews(dream_id: UUID, keep_key: str) -> None:
    """Delete every front-preview-v*.webp for this dream except ``keep_key``.

    Lazy, per-dream cleanup so previous preview versions don't pile up after a
    FRONT_PREVIEW_VERSION bump. This is best-effort: the new preview is already
    stored by the time we get here, so a cleanup failure must never surface to
    the caller (the worst case is a tiny orphaned WebP that costs ~nothing).
    """
    try:
        client = _r2_client()
        prefix = f"dreams/{dream_id}/front-preview-v"
        response = client.list_objects_v2(Bucket=settings.r2_bucket, Prefix=prefix)
        stale = [
            {"Key": obj["Key"]}
            for obj in response.get("Contents", [])
            if obj["Key"] != keep_key
        ]
        if stale:
            client.delete_objects(
                Bucket=settings.r2_bucket,
                Delete={"Objects": stale, "Quiet": True},
            )
    except (BotoCoreError, ClientError, RuntimeError):
        # Cleanup is optional; never fail an otherwise-successful preview upload.
        pass
