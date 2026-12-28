"""Write the same dreams with two models and compare the Korean, the format and the cost.

Every run calls the paid API: each model x 8 dreams. Nothing is sent without --yes.
    python scripts/compare_text_models.py --yes
"""

import argparse
import asyncio
import re
import sys
import time
from contextvars import ContextVar
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import settings  # noqa: E402
from app.services import ai_text_service as ai  # noqa: E402

DREAMS = [
    ("친구랑 학교 옥상에서 갑자기 몸이 떠올라서 밤하늘을 날았다", "몽환", "warm", "standard"),
    ("돌아가신 할머니가 된장찌개를 끓여주셨다. 말은 없으셨다", "추억", "polite", "standard"),
    ("회사 엘리베이터가 계속 올라가더니 문 열리니까 바다였음", "기괴함", "casual", "short"),
    ("시험인데 바지를 안 입고 감. 근데 교수님도 안 입음 ㅋㅋ", "코믹", "mz_comic", "short"),
    (
        "불 꺼진 복도에서 누가 뒤에서 뛰어왔다. 돌아보니 중학교 때 같은 반 남자애가 "
        "내 멱살을 잡았는데 얼굴이 없었다",
        "공포",
        "story",
        "standard",
    ),
    (
        "하얀 고래가 눈 덮인 마을 위를 천천히 헤엄쳤다. 나는 지붕에 앉아 고래 등에 쌓인 "
        "눈을 만졌고, 고래가 울 때마다 창문 불이 하나씩 켜졌다",
        "판타지",
        "poetic",
        "long",
    ),
    ("고양이가 말을 했는데 이사 가지 말라고 했다", "따뜻함", "warm", "short"),
    (
        "전 남친이랑 버스를 탔는데 기사가 우리 아빠였다. 아빠가 정류장마다 과일을 나눠줬고 "
        "마지막 정류장은 초등학교 운동장이었다. 거기서 졸업식을 다시 했다",
        "추억",
        "casual",
        "long",
    ),
]
# The Korean lengths STORY_LENGTH_GUIDES asks for.
STORY_RANGE = {"short": (160, 300), "standard": (300, 600), "long": (600, 900)}

# The narrator's gender is never given, so only these dreams may name one at all.
STATES_GENDER = re.compile("할머니|남자|남친|아빠")
GENDERED = re.compile(
    r"\b(?:female|male|(?:wo)?m[ae]n|girls?|boys?|she|he|hers?|his|him|skirt|dress)\b"
    "|그녀|소녀|소년|여자|남자|치마",
    re.IGNORECASE,
)

# What the model wrote before the app trims it, kept apart for each concurrent dream.
RAW: ContextVar[dict] = ContextVar("raw")


async def write(dream: tuple[str, str, str, str]) -> tuple[str, float]:
    raw: dict = {}
    RAW.set(raw)
    started = time.perf_counter()
    try:
        result = await ai.generate_dream_text(*dream)
    except Exception as error:  # noqa: BLE001 - one failed dream must not end a paid run
        return f"**실패:** {type(error).__name__}: {getattr(error, 'detail', error)}\n", 0.0
    seconds = time.perf_counter() - started

    low, high = STORY_RANGE[dream[3]]
    story, tags = str(raw.get("story", "")), raw.get("tags")
    checks = {
        f"본문 {len(story)}자 (목표 {low}-{high})": low <= len(story) <= high,
        f"제목 {len(str(raw.get('title', '')))}자": 8 <= len(str(raw.get("title", ""))) <= 20,
        f"태그 {tags}": isinstance(tags, list) and 2 <= len(tags) <= 3,
        f"장면 {len(str(raw.get('imageScene', '')).split())}단어": 35
        <= len(str(raw.get("imageScene", "")).split())
        <= 75,
    }
    if not STATES_GENDER.search(dream[0]):
        guessed = sorted(set(GENDERED.findall(f"{story} {raw.get('imageScene', '')}")))
        checks[f"지어낸 성별 {guessed}"] = not guessed
    marks = " · ".join(f"{'O' if ok else 'X'} {name}" for name, ok in checks.items())
    cost = result.cost_estimate or 0.0
    return (
        f"{marks}\n\n{seconds:.1f}초 · {result.token_count}토큰 · ${cost:.5f}\n\n"
        f"**{raw.get('title')}** / {raw.get('shortMessage')}\n\n{story}\n\n"
        f"> {raw.get('imageScene')}\n"
    ), cost


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--models", nargs="+", default=["claude-haiku-4-5", "claude-haiku-5-5"])
    parser.add_argument("--out", default="text_model_comparison.md")
    parser.add_argument("--yes", action="store_true", help="call the paid API")
    args = parser.parse_args()

    # Upper bound: about 3,500 prompt tokens per dream and every output at its max_tokens.
    outputs = sum(int(ai.STORY_LENGTH_GUIDES[length]["max_tokens"]) for *_, length in DREAMS)
    most = sum(ai._estimate_cost(m, 3500 * len(DREAMS), outputs) or 0 for m in args.models)
    print(f"{len(DREAMS)} dreams x {args.models}: at most about ${most:.3f}")
    if not args.yes:
        print("Nothing was sent. Add --yes to run it.")
        return
    settings.ai_mock_mode = False
    if not settings.anthropic_api_key:
        raise SystemExit("ANTHROPIC_API_KEY is not set")

    extract = ai._extract_tool_input

    def keep_raw(content):
        RAW.get().update(extract(content))
        return RAW.get()

    ai._extract_tool_input = keep_raw
    results = {}
    for model in args.models:
        settings.anthropic_text_model = model
        results[model] = await asyncio.gather(*(write(dream) for dream in DREAMS))

    report = []
    for index, dream in enumerate(DREAMS):
        report.append(f"## {index + 1}. {dream[0]}\n\n{' / '.join(dream[1:])}\n")
        report += [f"### {model}\n\n{results[model][index][0]}" for model in args.models]
    summary = "\n".join(
        f"- {model}: ${sum(cost for _, cost in rows):.5f}" for model, rows in results.items()
    )
    Path(args.out).write_text(
        f"# 글 생성 모델 비교\n\n{summary}\n\n" + "\n".join(report), encoding="utf-8"
    )
    print(f"{summary}\n{args.out}")


if __name__ == "__main__":
    asyncio.run(main())
