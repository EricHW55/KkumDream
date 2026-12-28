from types import SimpleNamespace
from unittest.mock import create_autospec

import pytest
from anthropic.resources.messages import AsyncMessages

from app.core.config import Settings, settings
from app.core.errors import BadRequestError
from app.services import ai_text_service

CARD = {
    "title": "고요한 옥상 비행",
    "shortMessage": "네 손을 잡고 날던 밤을 보낼게.",
    "story": "나는 옥상에서 친구와 함께 떠올랐다.",
    "tags": ["비행", "친구"],
    "imageScene": "Two friends float above a school rooftop at night",
}


def _answer(create, stop_reason, *content):
    usage = SimpleNamespace(input_tokens=2000, output_tokens=1000)
    message = SimpleNamespace(stop_reason=stop_reason, content=list(content), usage=usage)

    async def reply(*_args, **_kwargs):
        return message

    create.side_effect = reply


@pytest.fixture
def claude(monkeypatch):
    # The spec comes from the installed SDK, so an argument it dropped fails here.
    create = create_autospec(AsyncMessages.create)
    monkeypatch.setattr(AsyncMessages, "create", create)
    monkeypatch.setattr(settings, "ai_mock_mode", False)
    monkeypatch.setattr(settings, "anthropic_api_key", "test")
    monkeypatch.setattr(
        settings, "anthropic_text_model", Settings.model_fields["anthropic_text_model"].default
    )
    return create


async def test_card_is_read_from_the_tool_call_and_priced(claude) -> None:
    tool_call = SimpleNamespace(type="tool_use", name="create_dream_card", input=CARD)
    _answer(claude, "tool_use", SimpleNamespace(type="thinking"), tool_call)

    result = await ai_text_service.generate_dream_text("친구와 옥상을 날았다", None)

    assert (result.title, result.story) == (CARD["title"], CARD["story"])
    assert claude.call_args.kwargs["model"] == result.model_name == "claude-haiku-5-5"
    assert result.cost_estimate == pytest.approx(0.0007)


async def test_a_declined_dream_asks_the_user_to_rewrite_it(claude) -> None:
    _answer(claude, "refusal")

    with pytest.raises(BadRequestError):
        await ai_text_service.generate_dream_text("꿈", None)
