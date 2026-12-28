from functools import partial
from unittest.mock import Mock

import httpx
import pytest
import replicate

from app.services import image_generation_service as service


@pytest.fixture
def replicate_api(monkeypatch):
    """Serve the real Replicate client from memory. Returns the requests it made."""

    def serve(final_status, polls_until_final=1, error=None, throttled=0):
        calls = []

        def handle(request):
            calls.append((request.method, request.url.path))
            if len(calls) <= throttled:
                return httpx.Response(429, json={"detail": "Request was throttled."})
            polls = sum(method == "GET" for method, _ in calls)
            status = final_status if polls >= polls_until_final else "starting"
            if request.url.path.endswith("/cancel"):
                status = "canceled"
            return httpx.Response(
                200,
                json={
                    "id": "p1",
                    "model": "black-forest-labs/flux-schnell",
                    "version": "v",
                    "status": status,
                    "input": {},
                    "output": ["https://replicate.test/i.webp"] if status == "succeeded" else None,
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
    service._replicate_client.cache_clear()
    yield serve
    service._replicate_client.cache_clear()


async def test_returns_the_image_url_once_generation_finishes(replicate_api):
    calls = replicate_api("succeeded", polls_until_final=3)
    assert await service.generate_image_url("p") == "https://replicate.test/i.webp"
    assert calls[0] == ("POST", "/v1/models/black-forest-labs/flux-schnell/predictions")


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
    with pytest.raises(Exception, match="throttled"):
        await service.generate_image_url("p")
    assert len(calls) == service.RATE_LIMIT_TRIES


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
