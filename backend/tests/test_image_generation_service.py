import json
from functools import partial
from unittest.mock import Mock

import httpx
import pytest
import replicate

from app.core.config import Settings
from app.services import image_generation_service as service


class Calls(list):
    def __init__(self):
        super().__init__()
        self.inputs = []


@pytest.fixture
def replicate_api(monkeypatch):
    """Serve the real Replicate client from memory. Returns the requests it made."""

    def serve(final_status, polls_until_final=1, error=None, throttled=0, refused=None):
        calls = Calls()

        def handle(request):
            calls.append((request.method, request.url.path))
            if request.url.path.endswith("/predictions"):
                calls.inputs.append(json.loads(request.content)["input"])
            if len(calls) <= throttled:
                return httpx.Response(429, json={"detail": "Request was throttled."})
            if refused:
                return httpx.Response(refused, json={"detail": "refused"})
            polls = sum(method == "GET" for method, _ in calls)
            status = final_status if polls >= polls_until_final else "starting"
            if request.url.path.endswith("/cancel"):
                status = "canceled"
            return httpx.Response(
                200,
                json={
                    "id": "p1",
                    "model": "prunaai/p-image-ideogram",
                    "version": "v",
                    "status": status,
                    "input": {},
                    "output": "https://replicate.test/i.webp" if status == "succeeded" else None,
                    "logs": None,
                    "error": error if status == "failed" else None,
                },
            )

        client = Mock(wraps=partial(replicate.Client, transport=httpx.MockTransport(handle)))
        monkeypatch.setattr(replicate, "Client", client)
        return calls

    monkeypatch.setenv("REPLICATE_POLL_INTERVAL", "0.01")
    monkeypatch.setattr(service, "RATE_LIMIT_WAIT_SECONDS", 0, raising=False)
    monkeypatch.setattr(service.settings, "ai_mock_mode", False)
    monkeypatch.setattr(service.settings, "replicate_api_token", "test")
    monkeypatch.setattr(
        service.settings,
        "replicate_image_model",
        Settings.model_fields["replicate_image_model"].default,
    )
    service._replicate_client.cache_clear()
    yield serve
    service._replicate_client.cache_clear()


async def test_returns_the_image_url_once_generation_finishes(replicate_api):
    calls = replicate_api("succeeded", polls_until_final=3)
    assert await service.generate_image_url("p") == "https://replicate.test/i.webp"
    assert calls[0] == ("POST", "/v1/models/prunaai/p-image-ideogram/predictions")


async def test_asks_for_the_cheapest_quality_with_the_safety_filter_on(replicate_api) -> None:
    calls = replicate_api("succeeded")
    await service.generate_image_url("p")
    # The model's defaults cost five times more, rewrite the prompt and skip the filter.
    assert calls.inputs[0] | {"prompt": ""} == {
        "prompt": "",
        "thinking": "very low",
        "image_size": "1K",
        "aspect_ratio": "1:1",
        "prompt_upsampling": False,
        "output_format": "webp",
        "output_quality": 90,
        "enable_safety_filter": True,
    }


def test_a_leftover_flux_setting_does_not_bring_the_old_model_back(monkeypatch) -> None:
    monkeypatch.setenv("REPLICATE_FLUX_MODEL", "black-forest-labs/flux-schnell")
    model = Settings(_env_file=None).replicate_image_model
    assert model == "prunaai/p-image-ideogram"
    assert service.estimate_image_generation_cost(model) == 0.003


async def test_images_share_one_client_so_connections_do_not_pile_up(replicate_api):
    replicate_api("succeeded")
    await service.generate_image_url("p")
    await service.generate_image_url("p")
    assert replicate.Client.call_count == 1


async def test_waits_out_the_rate_limit_instead_of_failing_the_card(replicate_api):
    calls = replicate_api("succeeded", throttled=2)
    assert await service.generate_image_url("p") == "https://replicate.test/i.webp"
    assert [method for method, _ in calls] == ["POST", "POST", "POST", "GET"]


async def test_gives_up_when_the_rate_limit_never_clears(replicate_api):
    calls = replicate_api("succeeded", throttled=100)
    with pytest.raises(service.ImageServiceUnavailable, match="throttled"):
        await service.generate_image_url("p")
    assert len(calls) == service.RATE_LIMIT_TRIES


@pytest.mark.parametrize(
    ("status", "job_is_at_fault"),
    # Replicate does not document its out-of-credit status, so only bad input blames the job.
    [(400, True), (422, True), (401, False), (402, False), (403, False), (500, False)],
)
async def test_a_refused_request_blames_the_job_only_for_bad_input(
    replicate_api, status, job_is_at_fault
):
    replicate_api("succeeded", refused=status)
    with pytest.raises(Exception, match="refused") as caught:
        await service.generate_image_url("p")
    assert isinstance(caught.value, service.ImageServiceUnavailable) is not job_is_at_fault


async def test_generation_over_the_time_limit_is_cancelled(replicate_api, monkeypatch):
    monkeypatch.setattr(service, "IMAGE_TIMEOUT_SECONDS", 0.05, raising=False)
    calls = replicate_api("succeeded", polls_until_final=100)
    with pytest.raises(TimeoutError, match="timed out"):
        await service.generate_image_url("p")
    assert calls[-1] == ("POST", "/v1/predictions/p1/cancel")


@pytest.mark.parametrize(
    ("status", "error", "message"),
    [("failed", "NSFW content detected", "NSFW content detected"), ("canceled", None, "canceled")],
)
async def test_unfinished_generation_is_an_error(replicate_api, status, error, message):
    replicate_api(status, error=error)
    with pytest.raises(Exception, match=message):
        await service.generate_image_url("p")
