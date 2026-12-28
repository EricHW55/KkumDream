import asyncio
from functools import lru_cache

import replicate
from replicate.exceptions import ReplicateError
from replicate.prediction import Prediction

from app.core.config import settings

REPLICATE_IMAGE_COSTS = {
    "black-forest-labs/flux-schnell": 0.003,
}
DEFAULT_IMAGE_TEXTURE = "oil_pastel"
# The worker makes one image at a time, so a stuck generation would hold up every other card.
IMAGE_TIMEOUT_SECONDS = 120
# Below $5 of credit Replicate accepts one request every 10 seconds.
RATE_LIMIT_WAIT_SECONDS = 11
RATE_LIMIT_TRIES = 6
IMAGE_TEXTURE_GUIDES = {
    "watercolor": (
        "transparent watercolor material with translucent layered washes, "
        "wet-on-wet color bleeding, pigment granulation, paint blooms and "
        "backruns, uneven pooled pigment along ink edges, and rough cold-press "
        "paper fibers visible through every painted area"
    ),
    "acrylic": (
        "matte acrylic paint material with opaque layered color, visible brush "
        "strokes, dry-brush streaks, slight raised paint ridges, scumbled edges, "
        "and hand-painted paper tooth visible under the paint"
    ),
    "crayon": (
        "wax crayon material with chunky waxy strokes, uneven pressure marks, "
        "broken color gaps, overlapping hand-colored scribble texture, colored "
        "wax buildup at edges, and rough paper grain showing through"
    ),
    "colored_pencil": (
        "colored pencil material with fine pencil hatching, visible directional "
        "strokes, layered translucent pigment, soft burnished shading, uneven "
        "pressure, and paper tooth showing through the color"
    ),
    "oil_pastel": (
        "oil pastel and gouache material with creamy smudged pastel strokes, "
        "opaque soft color, finger-blended edges, visible waxy pastel ridges, "
        "gouache brush marks, and matte paper grain"
    ),
}


async def generate_image_url(image_prompt: str, image_texture: str | None = None) -> str:
    if settings.ai_mock_mode or not settings.replicate_api_token:
        return "mock://dream-image"

    final_prompt = apply_image_texture_prompt(image_prompt, image_texture)
    prediction = await _create_prediction(
        {
            "prompt": final_prompt,
            "go_fast": True,
            "num_outputs": 1,
            "aspect_ratio": "1:1",
            "num_inference_steps": 4,
            "megapixels": "1",
            "output_format": "webp",
            "output_quality": 90,
            "disable_safety_checker": False,
        }
    )
    try:
        async with asyncio.timeout(IMAGE_TIMEOUT_SECONDS):
            await prediction.async_wait()
    except TimeoutError as exc:
        # Otherwise it keeps running, and can be billed, while the retry makes another one.
        await prediction.async_cancel()
        raise TimeoutError(
            f"Image generation timed out after {IMAGE_TIMEOUT_SECONDS} seconds"
        ) from exc
    if prediction.status != "succeeded":
        raise RuntimeError(prediction.error or f"Image generation {prediction.status}")

    output = prediction.output
    if isinstance(output, list):
        return str(output[0])
    return str(output)


async def _create_prediction(model_input: dict) -> Prediction:
    # The Replicate client never retries a POST. A 429 made nothing, so trying again is free.
    for tries_left in reversed(range(RATE_LIMIT_TRIES)):
        try:
            return await _replicate_client().models.predictions.async_create(
                settings.replicate_flux_model, input=model_input
            )
        except ReplicateError as exc:
            if exc.status != 429 or not tries_left:
                raise
            await asyncio.sleep(RATE_LIMIT_WAIT_SECONDS)


# A new async client per image would leave its connection open for good.
@lru_cache(maxsize=1)
def _replicate_client() -> replicate.Client:
    return replicate.Client(api_token=settings.replicate_api_token)


def apply_image_texture_prompt(image_prompt: str, image_texture: str | None) -> str:
    texture = (
        image_texture if image_texture in IMAGE_TEXTURE_GUIDES else DEFAULT_IMAGE_TEXTURE
    )
    texture_guide = IMAGE_TEXTURE_GUIDES[texture]
    return (
        f"{image_prompt}. Use {texture_guide}; keep the same hand-drawn "
        "storybook drawing style, rounded picture-book shapes, muted cozy "
        "palette, and imperfect ink linework. Change only the physical art "
        "texture and material finish. Make the selected texture visible across "
        "the whole image, including characters, clothing, objects, sky, ground, "
        "and background. Not clean flat digital fills, not smooth vector-like "
        "coloring"
    )


def estimate_image_generation_cost(
    model_name: str, output_count: int = 1
) -> float | None:
    cost_per_image = REPLICATE_IMAGE_COSTS.get(model_name)
    if cost_per_image is None:
        return None
    return cost_per_image * output_count
