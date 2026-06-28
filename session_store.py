"""Login sessions stored in SQLite so tokens survive server restarts."""

from __future__ import annotations

from datetime import datetime, timezone

from app.database import get_connection


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class SessionStore:
    def create_session(self, username: str, token: str) -> None:
        with get_connection() as conn:
            conn.execute(
                "INSERT INTO sessions (token, username, created_at) VALUES (?, ?, ?)",
                (token, username, _now_iso()),
            )

    def delete_session(self, token: str) -> None:
        with get_connection() as conn:
            conn.execute("DELETE FROM sessions WHERE token = ?", (token,))

    def get_username(self, token: str) -> str | None:
        with get_connection() as conn:
            row = conn.execute(
                "SELECT username FROM sessions WHERE token = ?",
                (token,),
            ).fetchone()
        return row["username"] if row else None

    def is_valid(self, token: str, username: str) -> bool:
        with get_connection() as conn:
            row = conn.execute(
                "SELECT username FROM sessions WHERE token = ?",
                (token,),
            ).fetchone()
        return row is not None and row["username"] == username


session_store = SessionStore()
