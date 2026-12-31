"""Ends the process when its event loop stops turning, so that Fly starts it again.

Fly restarts a process that exits with an error, but never one that is still running, even
while it fails its health checks.
"""

import asyncio
import faulthandler

STUCK_SECONDS = 60


async def run_watchdog_loop() -> None:
    try:
        while True:
            # Winds the timer back up. It runs outside Python, so it goes off, writes where the
            # server was stuck to the log and exits even when no Python code can run.
            faulthandler.dump_traceback_later(STUCK_SECONDS, exit=True)
            await asyncio.sleep(STUCK_SECONDS / 6)
    finally:
        faulthandler.cancel_dump_traceback_later()
