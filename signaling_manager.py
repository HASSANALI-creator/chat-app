from __future__ import annotations

from typing import Dict

from fastapi import WebSocket


class SignalingManager:
    """Tracks signaling sockets by username for WebRTC peer exchange."""

    def __init__(self) -> None:
        self._connections: Dict[str, WebSocket] = {}

    async def connect(self, username: str, websocket: WebSocket) -> None:
        await websocket.accept()
        self._connections[username] = websocket

    def disconnect(self, username: str) -> None:
        self._connections.pop(username, None)

    async def send_to(self, username: str, payload: dict) -> bool:
        socket = self._connections.get(username)
        if socket is None:
            return False
        try:
            await socket.send_json(payload)
            return True
        except Exception:
            self.disconnect(username)
            return False
