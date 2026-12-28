"""One session-mode LISTEN connection per web process with active viewers."""

import asyncio
from contextlib import asynccontextmanager
from uuid import UUID

import asyncpg

from app.core.config import settings


class ChatEvents:
    def __init__(self):
        self.lock = asyncio.Lock()
        self.channels: dict[str, set[asyncio.Queue[str]]] = {}
        self.connection: asyncpg.Connection | None = None

    def emit(self, channel: str, event: str):
        for queue in self.channels.get(channel, ()):
            if queue.full():
                previous = queue.get_nowait()
                if previous == "disconnect" or previous == "reset" and event == "new":
                    event_for_queue = previous
                else:
                    event_for_queue = event
            else:
                event_for_queue = event
            queue.put_nowait(event_for_queue)

    def notify(self, conn, pid, channel, payload):
        event, _, room = payload.partition(":")
        if event in ("reset", "new"):
            self.emit(room, event)

    def terminated(self, conn):
        for room in self.channels:
            self.emit(room, "disconnect")

    @asynccontextmanager
    async def subscribe(self, room: UUID):
        channel = str(room)
        queue: asyncio.Queue[str] = asyncio.Queue(maxsize=1)
        async with self.lock:
            if not self.connection or self.connection.is_closed():
                url = settings.chat_listen_url or settings.database_url
                conn = await asyncpg.connect(
                    url.replace("postgresql+asyncpg:", "postgresql:", 1),
                    timeout=6,
                    command_timeout=6,
                    statement_cache_size=0,
                )
                try:
                    await conn.add_listener("kd_chat", self.notify)
                    conn.add_termination_listener(self.terminated)
                except BaseException:
                    conn.terminate()
                    raise
                self.connection = conn
            self.channels.setdefault(channel, set()).add(queue)
        try:
            yield queue
        finally:
            async with self.lock:
                self.channels[channel].remove(queue)
                if not self.channels[channel]:
                    del self.channels[channel]
                if not self.channels and self.connection:
                    conn, self.connection = self.connection, None
                    await conn.close(timeout=3)


events = ChatEvents()
