from __future__ import annotations

import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

DB_PATH = Path(__file__).resolve().parent.parent / "chat.db"
_CONNECT_KWARGS = {"timeout": 30.0, "check_same_thread": False}


class SafeConnection(sqlite3.Connection):
    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        try:
            super().__exit__(exc_type, exc_val, exc_tb)
        finally:
            self.close()


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_connection() -> sqlite3.Connection:
    connection = sqlite3.connect(DB_PATH, factory=SafeConnection, **_CONNECT_KWARGS)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


def init_db() -> None:
    with get_connection() as connection:
        connection.execute("PRAGMA journal_mode=WAL")
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                failed_login_attempts INTEGER NOT NULL DEFAULT 0,
                last_failed_login_at TEXT,
                is_online INTEGER NOT NULL DEFAULT 0,
                last_seen_at TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            """
        )
        # Check and add missing columns if the users table already existed
        cursor = connection.execute("PRAGMA table_info(users)")
        columns = [row["name"] for row in cursor.fetchall()]
        if "is_online" not in columns:
            connection.execute("ALTER TABLE users ADD COLUMN is_online INTEGER NOT NULL DEFAULT 0")
        if "last_seen_at" not in columns:
            connection.execute("ALTER TABLE users ADD COLUMN last_seen_at TEXT")
        if "failed_login_attempts" not in columns:
            connection.execute("ALTER TABLE users ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0")
        if "last_failed_login_at" not in columns:
            connection.execute("ALTER TABLE users ADD COLUMN last_failed_login_at TEXT")
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                username TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (username) REFERENCES users (username) ON DELETE CASCADE
            );
            """
        )
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS conversations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                type TEXT NOT NULL CHECK(type IN ('direct', 'group')),
                title TEXT,
                created_by_user_id INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE CASCADE
            );
            """
        )
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS direct_conversations (
                conversation_id INTEGER PRIMARY KEY,
                user_one_id INTEGER NOT NULL,
                user_two_id INTEGER NOT NULL,
                unique_key TEXT NOT NULL UNIQUE,
                FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE,
                FOREIGN KEY (user_one_id) REFERENCES users (id) ON DELETE CASCADE,
                FOREIGN KEY (user_two_id) REFERENCES users (id) ON DELETE CASCADE
            );
            """
        )
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS conversation_members (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                conversation_id INTEGER NOT NULL,
                user_id INTEGER NOT NULL,
                role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('admin', 'member')),
                joined_at TEXT NOT NULL,
                UNIQUE (conversation_id, user_id),
                FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
            );
            """
        )
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                conversation_id INTEGER NOT NULL,
                sender_id INTEGER NOT NULL,
                receiver_id INTEGER,
                content TEXT,
                message_type TEXT NOT NULL DEFAULT 'text' CHECK(message_type IN ('text', 'emoji', 'image', 'file', 'voice', 'system')),
                media_path TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT,
                edited_at TEXT,
                deleted_for_everyone_at TEXT,
                moderation_flagged INTEGER NOT NULL DEFAULT 0,
                FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE,
                FOREIGN KEY (sender_id) REFERENCES users (id) ON DELETE CASCADE,
                FOREIGN KEY (receiver_id) REFERENCES users (id) ON DELETE SET NULL
            );
            """
        )
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS message_status (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                message_id INTEGER NOT NULL,
                user_id INTEGER NOT NULL,
                status TEXT NOT NULL CHECK(status IN ('sent', 'delivered', 'read')),
                status_at TEXT NOT NULL,
                UNIQUE (message_id, user_id),
                FOREIGN KEY (message_id) REFERENCES messages (id) ON DELETE CASCADE,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
            );
            """
        )
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS deleted_messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                message_id INTEGER NOT NULL,
                user_id INTEGER NOT NULL,
                deleted_at TEXT NOT NULL,
                UNIQUE (message_id, user_id),
                FOREIGN KEY (message_id) REFERENCES messages (id) ON DELETE CASCADE,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
            );
            """
        )
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS moderation_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                message_id INTEGER,
                actor_user_id INTEGER,
                action TEXT NOT NULL,
                reason TEXT NOT NULL,
                original_excerpt TEXT,
                cleaned_excerpt TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (message_id) REFERENCES messages (id) ON DELETE SET NULL,
                FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE SET NULL
            );
            """
        )
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS call_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                caller_id INTEGER NOT NULL,
                callee_id INTEGER NOT NULL,
                status TEXT NOT NULL CHECK(status IN ('missed', 'accepted', 'rejected', 'ended')),
                started_at TEXT NOT NULL,
                ended_at TEXT,
                call_type TEXT NOT NULL DEFAULT 'voice' CHECK(call_type IN ('voice', 'video')),
                FOREIGN KEY (caller_id) REFERENCES users (id) ON DELETE CASCADE,
                FOREIGN KEY (callee_id) REFERENCES users (id) ON DELETE CASCADE
            );
            """
        )
        # Check and add call_type if the call_logs table already existed
        cursor = connection.execute("PRAGMA table_info(call_logs)")
        columns = [row["name"] for row in cursor.fetchall()]
        if "call_type" not in columns:
            connection.execute("ALTER TABLE call_logs ADD COLUMN call_type TEXT NOT NULL DEFAULT 'voice'")
        connection.execute("CREATE INDEX IF NOT EXISTS idx_users_username ON users (username);")
        connection.execute("CREATE INDEX IF NOT EXISTS idx_users_online ON users (is_online);")
        connection.execute("CREATE INDEX IF NOT EXISTS idx_conversation_members_conversation ON conversation_members (conversation_id);")
        connection.execute("CREATE INDEX IF NOT EXISTS idx_conversation_members_user ON conversation_members (user_id);")
        connection.execute("CREATE INDEX IF NOT EXISTS idx_messages_conversation_id ON messages (conversation_id);")
        connection.execute("CREATE INDEX IF NOT EXISTS idx_messages_sender_id ON messages (sender_id);")
        connection.execute("CREATE INDEX IF NOT EXISTS idx_messages_created_at ON messages (created_at);")
        connection.execute("CREATE INDEX IF NOT EXISTS idx_message_status_user_message ON message_status (user_id, message_id);")
        connection.execute("CREATE INDEX IF NOT EXISTS idx_deleted_messages_user_message ON deleted_messages (user_id, message_id);")
        connection.execute(
            "CREATE INDEX IF NOT EXISTS idx_messages_conv_id ON messages (conversation_id, id);"
        )
        connection.execute(
            "CREATE INDEX IF NOT EXISTS idx_direct_conversations_key ON direct_conversations (unique_key);"
        )
        connection.execute(
            "CREATE INDEX IF NOT EXISTS idx_call_logs_user ON call_logs (caller_id, callee_id, id);"
        )
