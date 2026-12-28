from dataclasses import dataclass
from typing import Any

from anthropic import AsyncAnthropic

from app.core.config import settings
from app.core.errors import BadRequestError

MOOD_DREAMY = "몽환"
MOOD_FANTASY = "판타지"
MOOD_SCARY = "공포"
MOOD_FUNNY = "코믹"
MOOD_WARM = "따뜻함"
MOOD_NOSTALGIC = "추억"
MOOD_STRANGE = "기괴함"
VALID_MOODS = (
    MOOD_DREAMY,
    MOOD_FANTASY,
    MOOD_SCARY,
    MOOD_FUNNY,
    MOOD_WARM,
    MOOD_NOSTALGIC,
    MOOD_STRANGE,
)
DEFAULT_MOOD = MOOD_DREAMY
TONE_WARM = "warm"
TONE_POLITE = "polite"
TONE_CASUAL = "casual"
TONE_MZ_COMIC = "mz_comic"
TONE_STORY = "story"
TONE_POETIC = "poetic"
VALID_TONES = (
    TONE_WARM,
    TONE_POLITE,
    TONE_CASUAL,
    TONE_MZ_COMIC,
    TONE_STORY,
    TONE_POETIC,
)
DEFAULT_TONE = TONE_WARM
LENGTH_SHORT = "short"
LENGTH_STANDARD = "standard"
LENGTH_LONG = "long"
VALID_STORY_LENGTHS = (LENGTH_SHORT, LENGTH_STANDARD, LENGTH_LONG)
DEFAULT_STORY_LENGTH = LENGTH_STANDARD
TONE_GUIDES = {
    TONE_WARM: {
        "label": "warm scene style",
        "instruction": (
            "Use soft, natural Korean with gentle warmth in word choice. "
            "Keep the story scene-focused and avoid letter-like reflection."
        ),
    },
    TONE_POLITE: {
        "label": "polite scene style",
        "instruction": (
            "Use calm, respectful 존댓말. Keep sentences clear, composed, "
            "and focused on what happened in the scene."
        ),
    },
    TONE_CASUAL: {
        "label": "casual scene style",
        "instruction": (
            "Use natural, everyday Korean 반말 as if talking to a close friend. "
            "Keep it relaxed and direct while describing the scene itself."
        ),
    },
    TONE_MZ_COMIC: {
        "label": "MZ comic scene style",
        "instruction": (
            "Use playful Korean with modern slang and abbreviations where natural, "
            "such as ㅋㅋ, ㄹㅇ, 찐, 텐션, 레전드, and 폼 미쳤다. Keep it funny, "
            "scene-based, and readable; avoid insults, obscenity, or harsh sarcasm."
        ),
    },
    TONE_STORY: {
        "label": "literary story style",
        "instruction": (
            "Use scene-focused narrative prose. Emphasize motion, atmosphere, "
            "and sensory details while staying concise."
        ),
    },
    TONE_POETIC: {
        "label": "poetic style",
        "instruction": (
            "Use compact, lyrical Korean with vivid sensory images. Avoid "
            "obscure wording, ornate emotion, and sentimental closing lines."
        ),
    },
}
STORY_LENGTH_GUIDES = {
    LENGTH_SHORT: {
        "label": "concise",
        "instruction": (
            "story: 160-300 Korean characters. Keep only the clearest dream "
            "scene, action, and concrete sensory detail."
        ),
        "max_chars": 340,
        "max_tokens": 1300,
    },
    LENGTH_STANDARD: {
        "label": "balanced",
        "instruction": (
            "story: 300-600 Korean characters. Connect the dream naturally "
            "without making it a long fantasy plot."
        ),
        "max_chars": 660,
        "max_tokens": 1700,
    },
    LENGTH_LONG: {
        "label": "rich",
        "instruction": (
            "story: 600-900 Korean characters. Let the scene breathe with "
            "more sensory detail while keeping the user's original sequence visible."
        ),
        "max_chars": 940,
        "max_tokens": 2200,
    },
}
ANTHROPIC_TOKEN_PRICES = {
    # Prompts over 100K tokens cost more; a dream memo is at most 500 characters.
    "claude-haiku-5-5": (0.1, 0.5),
    "claude-haiku-4-5": (1.0, 5.0),
    "claude-sonnet-4-6": (3.0, 15.0),
}

CREATE_DREAM_CARD_TOOL = {
    "name": "create_dream_card",
    "description": "Create the Korean dream-card text and a compact image scene.",
    "input_schema": {
        "type": "object",
        "additionalProperties": False,
        "required": [
            "title",
            "shortMessage",
            "story",
            "tags",
            "imageScene",
        ],
        "properties": {
            "title": {
                "type": "string",
                "description": "Korean title, 8-20 Korean characters.",
            },
            "shortMessage": {
                "type": "string",
                "description": (
                    "Korean gift-card message, 16-45 Korean characters, "
                    "dream-specific and friendly."
                ),
            },
            "story": {
                "type": "string",
                "description": (
                    "Korean scene-focused first-person dream narrative following "
                    "requested length."
                ),
            },
            "tags": {
                "type": "array",
                "minItems": 2,
                "maxItems": 3,
                "items": {"type": "string"},
                "description": "2-3 short Korean words, no hashtags.",
            },
            "imageScene": {
                "type": "string",
                "description": (
                    "English visual scene only, 35-75 words, no style terms. "
                    "Describe one place, named roles, gender/age cues when "
                    "present, the exact visual action, who does it to whom, "
                    "and 2-4 concrete supporting details."
                ),
            },
        },
    },
}

SYSTEM_PROMPT = """
You write Korean dream-card scenes for KkumDream.
Preserve the user's core dream scenes and symbols.
Make the result suitable to send to a close friend.
Do not interpret the dream or explain its meaning.
Write the story as scene-focused first-person narrative, like a diary entry or
quiet fiction.
Do not add after-the-fact feelings, lessons, encouragement, reader questions,
comfort, or reflective closing sentences.
Add only gentle connective details when needed.
Never mention AI, prompts, tools, JSON, policies, or image generation to the user.
Use the create_dream_card tool exactly once.
""".strip()

# Single unified art style for every card. Lead the final prompt with the medium
# so flux locks onto "hand-drawn" instead of drifting toward a photo. Moods only
# tint palette/atmosphere; they must never change the medium or rendering style.
IMAGE_STYLE_PREFIX = "A hand-drawn storybook illustration"
IMAGE_STYLE_GUIDE = """
drawn by hand on grainy textured art paper, gentle muted color palette, naive
children's picture-book art, rounded hand-painted shapes, imperfect hand-made
linework, soft diffuse overcast light, cozy and emotionally warm, clear focal
subject, mobile card thumbnail friendly, absolutely not a photograph, not
photorealistic, not a 3D render, not CGI, not anime, no glossy reflections, no
camera bokeh, no realistic skin or fabric texture
""".replace("\n", " ").strip()
IMAGE_WORLD_BUILDING_GUIDE = """
turn the dream memo into a layered emotional situation rather than isolated
symbols; show a small believable world with foreground, midground, and background
details; include several relevant objects, environmental clues, and a clear path
for the eye to travel; prefer poetic visual metaphor, scale contrast, and
atmosphere over literal diagram-like explanation; keep the scene readable and not
cluttered
""".replace("\n", " ").strip()
IMAGE_ACTION_FIDELITY_GUIDE = """
keep the user's core visual action unambiguous; preserve character roles, gender
cues, and who is touching or holding what; avoid vague words like someone or
another person when ownership matters; show tense physical contact only as
non-graphic, non-sexual, no-injury body language
""".replace("\n", " ").strip()
# Keep each mood to palette + atmosphere ONLY, so the hand-drawn medium stays
# identical across moods and just the feeling shifts.
MOOD_IMAGE_GUIDES = {
    MOOD_DREAMY: (
        "dreamy atmosphere with a hazy glow, floating light and a soft "
        "lavender-blue palette, quiet wonder"
    ),
    MOOD_FANTASY: (
        "fantasy atmosphere with gentle sparkles and a magical sense of scale, "
        "warm storybook palette, adventurous wonder"
    ),
    MOOD_SCARY: (
        "softly eerie atmosphere with moonlit shadows and a cool muted palette, "
        "gentle suspense, no gore, no violence"
    ),
    MOOD_FUNNY: (
        "playful cheerful atmosphere with whimsical shapes and a bright candy "
        "palette, light visual humor"
    ),
    MOOD_WARM: (
        "cozy affectionate atmosphere with soft warm light and a peach, cream "
        "and honey palette, comforting and tender"
    ),
    MOOD_NOSTALGIC: (
        "nostalgic atmosphere with faded afternoon light and a gentle sepia "
        "palette, memory-like softness"
    ),
    MOOD_STRANGE: (
        "gently uncanny atmosphere with offbeat objects and a muted mysterious "
        "palette, surreal but calm"
    ),
}


@dataclass(frozen=True)
class DreamTextResult:
    title: str
    short_message: str
    summary: str
    story: str
    main_mood: str
    tags: list[str]
    image_prompt: str
    model_name: str
    token_count: int | None = None
    cost_estimate: float | None = None


async def generate_dream_text(
    raw_input: str,
    mood: str | None,
    tone: str | None = None,
    story_length: str | None = None,
) -> DreamTextResult:
    if settings.ai_mock_mode or not settings.anthropic_api_key:
        return _mock_dream_text(raw_input, mood, tone, story_length)
    return await _generate_with_anthropic(raw_input, mood, tone, story_length)


def _mock_dream_text(
    raw_input: str,
    mood: str | None,
    tone: str | None,
    story_length: str | None,
) -> DreamTextResult:
    selected_mood = _select_mood(mood)
    selected_tone = _select_tone(tone)
    selected_story_length = _select_story_length(story_length)
    clipped = raw_input.strip()[:70] or "이름 없는 장면"
    short_message = (
        "오늘 떠오른 꿈을 조용히 "
        "건네고 싶어."
    )
    return DreamTextResult(
        title=f"{selected_mood}한 꿈 조각",
        short_message=short_message,
        summary=short_message,
        story=_apply_mock_length(
            _apply_mock_tone(_build_mock_story(clipped), selected_tone),
            selected_story_length,
        ),
        main_mood=selected_mood,
        tags=[selected_mood, "기억", "선물"],
        image_prompt=_build_final_image_prompt(
            _fallback_image_scene(clipped, ""), selected_mood
        ),
        model_name="mock",
    )


async def _generate_with_anthropic(
    raw_input: str,
    mood: str | None,
    tone: str | None,
    story_length: str | None,
) -> DreamTextResult:
    selected_mood = _select_mood(mood)
    selected_tone = _select_tone(tone)
    selected_story_length = _select_story_length(story_length)
    async with AsyncAnthropic(api_key=settings.anthropic_api_key, timeout=60.0) as client:
        message = await client.messages.create(
            model=settings.anthropic_text_model,
            max_tokens=STORY_LENGTH_GUIDES[selected_story_length]["max_tokens"],
            system=SYSTEM_PROMPT,
            tools=[CREATE_DREAM_CARD_TOOL],
            tool_choice={"type": "tool", "name": CREATE_DREAM_CARD_TOOL["name"]},
            messages=[
                {
                    "role": "user",
                    "content": _build_user_prompt(
                        raw_input.strip(),
                        selected_mood,
                        selected_tone,
                        selected_story_length,
                    ),
                }
            ],
        )
    if message.stop_reason == "refusal":
        # Safety classifiers can decline a dream; this is an HTTP 200 without a tool call.
        raise BadRequestError(
            "이 내용으로는 카드를 만들 수 없어요. 표현을 바꿔 다시 시도해 주세요."
        )
    tool_input = _extract_tool_input(message.content)
    input_tokens = getattr(message.usage, "input_tokens", 0)
    output_tokens = getattr(message.usage, "output_tokens", 0)
    return _normalize_result(
        tool_input,
        selected_mood=selected_mood,
        selected_story_length=selected_story_length,
        model_name=settings.anthropic_text_model,
        input_tokens=input_tokens,
        output_tokens=output_tokens,
    )


def _build_user_prompt(
    raw_input: str,
    mood: str,
    tone: str,
    story_length: str,
) -> str:
    tone_guide = TONE_GUIDES[tone]
    length_guide = STORY_LENGTH_GUIDES[story_length]
    return f"""
User dream memo:
{raw_input}

Mood: {mood}
Writing tone — {tone_guide["label"]}: {tone_guide["instruction"]}
Story length — {length_guide["label"]}: {length_guide["instruction"]}

Write the dream card:
- Apply the writing tone to shortMessage and story.
- shortMessage: a sender-facing line that feels like a small gift, specific to this dream.
  Refer only to events that are in the memo.
- story: rewrite only the user's dream scenes as a first-person narrative. Keep
  the user's events, objects, setting, and sequence visible.
- End story on a concrete scene, action, object, or sensation from the dream.
- Do not end with post-dream feelings, interpretation, comfort, lessons, reader
  questions, or sentimental reflection.
- imageScene: English visual scene only. Describe the main objects, place,
  atmosphere, visual action, and a few supporting objects. Make it one situation
  inside a place, not a list of symbols. No style words, no "no text" phrases.
- For imageScene, make character roles visually specific. Preserve gender/age
  cues from the memo, name the actor and receiver of each action, and clarify
  ownership and body location when clothing or contact is involved. Prefer
  "the narrator's trouser cuff near the ankle" over "someone's pants", and
  "a former male classmate grips the front of the narrator's jacket collar"
  over "a boy reaches toward a girl".
- Never guess a gender, for the narrator or anyone else. If the memo does not
  state it, use neutral words in every field ("the narrator", "a friend",
  "their") and no gendered nouns, pronouns, clothing, or hairstyles. Do not
  mention that the gender is unknown.

Avoid: dream interpretation, fortune-telling, therapy or moral lessons; new
characters, added violence, gore, nudity, sexual content, and real brand names.
If the user's dream includes tense physical contact, preserve the core action
in a non-graphic, non-sexual, no-injury way.
Avoid closing lines like "마음이 남아있었어", "따뜻함이 남았어",
"너는 무엇을 느꼈을까", "깨어나니 그리웠어", or similar reflective endings.
""".strip()


def _extract_tool_input(content: list[Any]) -> dict[str, Any]:
    for block in content:
        if (
            getattr(block, "type", None) == "tool_use"
            and getattr(block, "name", None) == CREATE_DREAM_CARD_TOOL["name"]
        ):
            tool_input = getattr(block, "input", None)
            if isinstance(tool_input, dict):
                return tool_input
    raise RuntimeError("Claude did not return a dream-card tool result")


def _normalize_result(
    data: dict[str, Any],
    *,
    selected_mood: str,
    selected_story_length: str,
    model_name: str,
    input_tokens: int,
    output_tokens: int,
) -> DreamTextResult:
    title = _text(data.get("title"), "꿈 조각", 80)
    short_message = _text(
        data.get("shortMessage"),
        "오늘의 꿈을 너에게 건네고 "
        "싶어.",
        120,
    )
    story = _text(
        data.get("story"),
        short_message,
        int(STORY_LENGTH_GUIDES[selected_story_length]["max_chars"]),
    )
    summary = short_message
    main_mood = selected_mood
    tags = _normalize_tags(data.get("tags"), main_mood)
    image_scene = _text(
        data.get("imageScene"),
        _fallback_image_scene(summary, story),
        600,
    )
    image_prompt = _build_final_image_prompt(image_scene, main_mood)

    token_count = input_tokens + output_tokens
    cost_estimate = _estimate_cost(model_name, input_tokens, output_tokens)

    return DreamTextResult(
        title=title,
        short_message=short_message,
        summary=summary,
        story=story,
        main_mood=main_mood,
        tags=tags,
        image_prompt=image_prompt,
        model_name=model_name,
        token_count=token_count,
        cost_estimate=cost_estimate,
    )


def _select_mood(mood: str | None) -> str:
    if mood in VALID_MOODS:
        return mood
    return DEFAULT_MOOD


def _select_tone(tone: str | None) -> str:
    if tone in VALID_TONES:
        return tone
    return DEFAULT_TONE


def _select_story_length(story_length: str | None) -> str:
    if story_length in VALID_STORY_LENGTHS:
        return story_length
    return DEFAULT_STORY_LENGTH


def _build_mock_story(scene: str) -> str:
    return (
        f"꿈속에서 {scene} 장면이 이어졌어요. 주변은 조용했고, "
        "눈앞의 물건과 사람들은 천천히 움직였어요. 나는 그 흐름을 "
        "따라가며 방금 본 것들을 하나씩 바라봤어요. 어느 순간 장면이 "
        "조금 흔들리더니, 마지막으로 남은 소리와 빛이 화면처럼 멈춰 "
        "있었어요."
    )


def _apply_mock_length(story: str, story_length: str) -> str:
    if story_length == LENGTH_SHORT:
        return story[:320]
    if story_length == LENGTH_LONG:
        return (
            f"{story} "
            "그 다음에는 배경이 조금 넓어졌고, 가까이 있던 사물의 "
            "윤곽이 더 또렷하게 보였어요. 나는 그 사이를 지나며 "
            "발밑의 감각과 멀리서 들리는 소리를 차례로 확인했어요."
        )[:1000]
    return story[:760]


def _apply_mock_tone(story: str, tone: str) -> str:
    if tone == TONE_CASUAL:
        return story.replace(
            "었어요.",
            "었어.",
        )
    if tone == TONE_MZ_COMIC:
        return (
            story.replace(
                "었어요.",
                "었어.",
                2,
            )
            + " 장면 전환이 꽤 빠르고 이상해서, 눈앞에서 벌어지는 걸 "
            "따라가기도 바빴어."
        )
    if tone == TONE_STORY:
        return story.replace(
            "었어요.",
            "었습니다.",
            2,
        )
    if tone == TONE_POETIC:
        return (
            f"{story} "
            "빛은 얇게 번지고, 장면의 가장자리는 천천히 흐려졌어요."
        )
    return story


def _text(value: Any, fallback: str, limit: int) -> str:
    if isinstance(value, str):
        text = " ".join(value.split())
    else:
        text = ""
    if not text:
        text = fallback
    return text[:limit]


def _normalize_tags(value: Any, main_mood: str) -> list[str]:
    if isinstance(value, list):
        tags = [_text(item, "", 12) for item in value]
        tags = [tag for tag in tags if tag]
    else:
        tags = []

    unique_tags: list[str] = []
    for tag in [main_mood, *tags, "꿈"]:
        if tag and tag not in unique_tags:
            unique_tags.append(tag)
        if len(unique_tags) == 3:
            break
    return unique_tags[:3]


def _build_final_image_prompt(image_scene: str, mood: str) -> str:
    scene = " ".join(image_scene.split()).strip()
    mood_guide = MOOD_IMAGE_GUIDES.get(mood, MOOD_IMAGE_GUIDES[DEFAULT_MOOD])
    return (
        f"{IMAGE_STYLE_PREFIX} of {scene}. {mood_guide}. "
        f"{IMAGE_ACTION_FIDELITY_GUIDE}. {IMAGE_WORLD_BUILDING_GUIDE}. "
        f"{IMAGE_STYLE_GUIDE}, "
        "square composition, no text, no logo, no watermark"
    )


def _fallback_image_scene(summary: str, story: str) -> str:
    base = " ".join((summary or story or "").split())[:120]
    if not base:
        base = "조용한 꿈의 장면"
    return f"A gentle dream scene inspired by: {base}"


def _estimate_cost(model_name: str, input_tokens: int, output_tokens: int) -> float | None:
    for model_prefix, (input_price, output_price) in ANTHROPIC_TOKEN_PRICES.items():
        if model_name.startswith(model_prefix):
            return (
                (input_tokens / 1_000_000) * input_price
                + (output_tokens / 1_000_000) * output_price
            )
    return None
