"""The watchdog ends its own process, so each case runs in one of its own."""

import subprocess
import sys

import pytest

SERVER = """
import asyncio, time
from app.core import watchdog

watchdog.STUCK_SECONDS = 1

async def main():
    task = asyncio.create_task(watchdog.run_watchdog_loop())
    await asyncio.sleep(0.1)
    {work}
    task.cancel()
    await asyncio.gather(task, return_exceptions=True)
    time.sleep(1.5)
    print("still here")

asyncio.run(main())
"""


@pytest.mark.parametrize(
    ("work", "exit_code", "output"),
    [
        # Requests that only wait, and work after a normal shutdown, must not end the server.
        ("await asyncio.sleep(2)", 0, "still here"),
        ("time.sleep(20)", 1, ""),
    ],
)
def test_only_a_stuck_server_is_ended(work, exit_code, output):
    done = subprocess.run(
        [sys.executable, "-c", SERVER.format(work=work)],
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert (done.returncode, done.stdout.strip()) == (exit_code, output), done.stderr
    # The log must say where it was stuck.
    assert ("Timeout" in done.stderr and "File" in done.stderr) is bool(exit_code)


@pytest.mark.parametrize(("environment", "watched"), [("production", True), ("local", False)])
async def test_the_production_server_watches_itself(monkeypatch, environment, watched):
    import asyncio

    from app import main

    started = []

    async def wait_forever(name):
        started.append(name)
        await asyncio.Event().wait()

    for name in (
        "run_midnight_cleanup_loop",
        "run_image_backup_loop",
        "run_billing_reconciliation_loop",
        "run_watchdog_loop",
    ):
        monkeypatch.setattr(main, name, lambda name=name: wait_forever(name), raising=False)
    monkeypatch.setattr(main.settings, "environment", environment)
    monkeypatch.setattr(type(main.settings), "validate_production_settings", lambda self: None)
    app = main.create_app()
    async with app.router.lifespan_context(app):
        await asyncio.sleep(0)
    assert ("run_watchdog_loop" in started) is watched
