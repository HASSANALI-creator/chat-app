from __future__ import annotations

import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from app.database import get_connection
from app.security import hash_password, verify_password

SUSPICIOUS_THRESHOLD = 3
SUSPICIOUS_WINDOW_MINUTES = 15


@dataclass
class LoginResult:
    success: bool
    message: str
    token: str | None = None
    suspicious_activity: bool = False
    failed_login_attempts: int = 0


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _parse_iso(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value)
    except ValueError:
        return None


def create_user(username: str, password: str) -> tuple[bool, str]:
    now = _utc_now_iso()
    with get_connection() as connection:
        existing = connection.execute(
            "SELECT id FROM users WHERE username = ?",
            (username,),
        ).fetchone()
        if existing:
            return False, "Username already exists."

        connection.execute(
            """
            INSERT INTO users (username, password_hash, failed_login_attempts, created_at, updated_at)
            VALUES (?, ?, 0, ?, ?)
            """,
            (username, hash_password(password), now, now),
        )
    return True, "Signup successful."


def login_user(username: str, password: str) -> LoginResult:
    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()

    with get_connection() as connection:
        user = connection.execute(
            """
            SELECT id, password_hash, failed_login_attempts, last_failed_login_at
            FROM users
            WHERE username = ?
            """,
            (username,),
        ).fetchone()

        if not user:
            return LoginResult(
                success=False,
                message="Invalid username or password.",
                suspicious_activity=False,
                failed_login_attempts=0,
            )

        if verify_password(password, user["password_hash"]):
            connection.execute(
                """
                UPDATE users
                SET failed_login_attempts = 0,
                    last_failed_login_at = NULL,
                    updated_at = ?
                WHERE id = ?
                """,
                (now_iso, user["id"]),
            )
            token = secrets.token_urlsafe(32)
            # Same DB connection — no nested open (nested opens cause "database is locked").
            connection.execute(
                "INSERT INTO sessions (token, username, created_at) VALUES (?, ?, ?)",
                (token, username, now_iso),
            )
            return LoginResult(
                success=True,
                message="Login successful.",
                token=token,
                suspicious_activity=False,
                failed_login_attempts=0,
            )

        # failed login handling
        failed_attempts = int(user["failed_login_attempts"]) + 1
        last_failed_login = _parse_iso(user["last_failed_login_at"])
        suspicious = False

        if failed_attempts >= SUSPICIOUS_THRESHOLD:
            if last_failed_login and (now - last_failed_login) <= timedelta(
                minutes=SUSPICIOUS_WINDOW_MINUTES
            ):
                suspicious = True
            elif failed_attempts > SUSPICIOUS_THRESHOLD:
                suspicious = True

        connection.execute(
            """
            UPDATE users
            SET failed_login_attempts = ?,
                last_failed_login_at = ?,
                updated_at = ?
            WHERE id = ?
            """,
            (failed_attempts, now_iso, now_iso, user["id"]),
        )

        return LoginResult(
            success=False,
            message="Invalid username or password.",
            suspicious_activity=suspicious,
            failed_login_attempts=failed_attempts,
        )