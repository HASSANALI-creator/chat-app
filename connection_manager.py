from __future__ import annotations

from collections import defaultdict
from typing import DefaultDict, List

from fastapi import WebSocket


class ConnectionManager:
    """Tracks websocket connections by username and handles targeted broadcasts."""

    def __init__(self) -> None:
        self._connections: DefaultDict[str, set[WebSocket]] = defaultdict(set)

    @property
    def active_connections(self) -> List[WebSocket]:
        sockets: List[WebSocket] = []
        for user_sockets in self._connections.values():
            sockets.extend(list(user_sockets))
        return sockets

    def online_users(self) -> List[str]:
        return sorted(
            [username for username, sockets in self._connections.items() if sockets],
            key=lambda value: value.lower(),
        )

    async def connect(self, username: str, websocket: WebSocket) -> None:
        await websocket.accept()
        self._connections[username].add(websocket)

    def disconnect(self, username: str, websocket: WebSocket | None = None) -> bool:
        current_set = self._connections.get(username)
        if not current_set:
            return False
        if websocket is None:
            self._connections.pop(username, None)
            return True
        if websocket in current_set:
            current_set.remove(websocket)
        if not current_set:
            self._connections.pop(username, None)
        return True

    async def send_to_user(self, username: str, payload: dict) -> bool:
        sockets = list(self._connections.get(username, set()))
        if not sockets:
            return False
        delivered_any = False
        for socket in sockets:
            try:
                await socket.send_json(payload)
                delivered_any = True
            except Exception:
                self.disconnect(username, socket)
        return delivered_any

    async def broadcast(
        self, payload: dict, exclude_usernames: set[str] | None = None
    ) -> None:
        excluded = exclude_usernames or set()
        for username, sockets in list(self._connections.items()):
            if username in excluded:
                continue
            for socket in list(sockets):
                try:
                    await socket.send_json(payload)
                except Exception:
                    self.disconnect(username, socket)
