import pytest

from app.services.ai_text_service import MOOD_FUNNY, VALID_MOODS, _build_final_image_prompt
from app.services.image_generation_service import IMAGE_TEXTURE_GUIDES, apply_image_texture_prompt

SCENE = (
    "One person and one gray cat in a small sunlit room full of cardboard moving boxes. "
    "The person, in a yellow sweater, sits on the wooden floor holding a roll of tape. "
    "The cat sits in front of them with its mouth open, as if speaking, one paw resting on "
    "the person's knee. Afternoon light falls through a bare window across the floorboards."
)


@pytest.mark.parametrize("texture", IMAGE_TEXTURE_GUIDES)
def test_the_chosen_texture_comes_before_the_scene(texture) -> None:
    prompt = apply_image_texture_prompt(_build_final_image_prompt(SCENE, MOOD_FUNNY), texture)

    assert prompt.index(IMAGE_TEXTURE_GUIDES[texture]) < prompt.index(SCENE)


@pytest.mark.parametrize("mood", VALID_MOODS)
@pytest.mark.parametrize("texture", IMAGE_TEXTURE_GUIDES)
def test_the_dream_is_not_buried_under_style_words(mood, texture) -> None:
    prompt = apply_image_texture_prompt(_build_final_image_prompt(SCENE, mood), texture)

    assert len(SCENE.split()) / len(prompt.split()) > 0.33


def test_unknown_texture_falls_back_to_oil_pastel() -> None:
    assert IMAGE_TEXTURE_GUIDES["oil_pastel"] in apply_image_texture_prompt("scene", "unknown")
