from __future__ import annotations

from collections import defaultdict
from typing import Any

from app.database import get_connection, utc_now_iso

MESSAGE_FETCH_LIMIT = 500


def _row_to_dict(row: Any) -> dict[str, Any]:
    return dict(row) if row else {}


def get_user_by_username(username: str) -> dict[str, Any] | None:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT id, username, is_online, last_seen_at FROM users WHERE username = ?",
            (username,),
        ).fetchone()
    return dict(row) if row else None


def mark_user_online(username: str, online: bool) -> None:
    with get_connection() as conn:
        conn.execute(
            """
            UPDATE users
            SET is_online = ?,
                last_seen_at = ?,
                updated_at = ?
            WHERE username = ?
            """,
            (1 if online else 0, utc_now_iso(), utc_now_iso(), username),
        )


def list_users() -> list[dict[str, Any]]:
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT id, username, is_online, last_seen_at
            FROM users
            ORDER BY LOWER(username)
            """
        ).fetchall()
    return [dict(row) for row in rows]


def _conversation_participants(conn: Any, conversation_id: int) -> list[int]:
    rows = conn.execute(
        "SELECT user_id FROM conversation_members WHERE conversation_id = ?",
        (conversation_id,),
    ).fetchall()
    return [int(row["user_id"]) for row in rows]


def create_or_get_direct_conversation(
    current_user_id: int, target_user_id: int
) -> dict[str, Any]:
    low_id, high_id = sorted([current_user_id, target_user_id])
    unique_key = f"{low_id}:{high_id}"
    now = utc_now_iso()
    with get_connection() as conn:
        existing = conn.execute(
            """
            SELECT c.id, c.type, c.title, c.updated_at
            FROM conversations c
            JOIN direct_conversations d ON d.conversation_id = c.id
            WHERE d.unique_key = ?
            """,
            (unique_key,),
        ).fetchone()
        if existing:
            return dict(existing)

        cursor = conn.execute(
            """
            INSERT INTO conversations (type, title, created_by_user_id, created_at, updated_at)
            VALUES ('direct', NULL, ?, ?, ?)
            """,
            (current_user_id, now, now),
        )
        conversation_id = int(cursor.lastrowid)
        conn.execute(
            """
            INSERT INTO direct_conversations (conversation_id, user_one_id, user_two_id, unique_key)
            VALUES (?, ?, ?, ?)
            """,
            (conversation_id, low_id, high_id, unique_key),
        )
        conn.execute(
            """
            INSERT INTO conversation_members (conversation_id, user_id, role, joined_at)
            VALUES (?, ?, 'member', ?), (?, ?, 'member', ?)
            """,
            (conversation_id, low_id, now, conversation_id, high_id, now),
        )
        row = conn.execute(
            "SELECT id, type, title, updated_at FROM conversations WHERE id = ?",
            (conversation_id,),
        ).fetchone()
    return _row_to_dict(row)


def create_group_conversation(
    creator_user_id: int, title: str, member_user_ids: list[int]
) -> dict[str, Any]:
    now = utc_now_iso()
    clean_members = sorted(set(member_user_ids + [creator_user_id]))
    with get_connection() as conn:
        cursor = conn.execute(
            """
            INSERT INTO conversations (type, title, created_by_user_id, created_at, updated_at)
            VALUES ('group', ?, ?, ?, ?)
            """,
            (title.strip(), creator_user_id, now, now),
        )
        conversation_id = int(cursor.lastrowid)
        for user_id in clean_members:
            role = "admin" if user_id == creator_user_id else "member"
            conn.execute(
                """
                INSERT INTO conversation_members (conversation_id, user_id, role, joined_at)
                VALUES (?, ?, ?, ?)
                """,
                (conversation_id, user_id, role, now),
            )
        row = conn.execute(
            "SELECT id, type, title, updated_at FROM conversations WHERE id = ?",
            (conversation_id,),
        ).fetchone()
    return _row_to_dict(row)


def is_member(conversation_id: int, user_id: int) -> bool:
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT 1
            FROM conversation_members
            WHERE conversation_id = ? AND user_id = ?
            """,
            (conversation_id, user_id),
        ).fetchone()
    return row is not None


def is_group_admin(conversation_id: int, user_id: int) -> bool:
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT 1
            FROM conversation_members
            WHERE conversation_id = ? AND user_id = ? AND role = 'admin'
            """,
            (conversation_id, user_id),
        ).fetchone()
    return row is not None


def add_group_member(conversation_id: int, target_user_id: int) -> None:
    with get_connection() as conn:
        conn.execute(
            """
            INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, role, joined_at)
            VALUES (?, ?, 'member', ?)
            """,
            (conversation_id, target_user_id, utc_now_iso()),
        )


def remove_group_member(conversation_id: int, target_user_id: int) -> None:
    with get_connection() as conn:
        conn.execute(
            """
            DELETE FROM conversation_members
            WHERE conversation_id = ? AND user_id = ?
            """,
            (conversation_id, target_user_id),
        )


def list_conversations_for_user(user_id: int, search: str = "") -> list[dict[str, Any]]:
    token = f"%{search.strip().lower()}%"
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT
                c.id,
                c.type,
                c.title,
                c.updated_at,
                MAX(m.created_at) AS last_message_at,
                (
                    SELECT content
                    FROM messages lm
                    WHERE lm.conversation_id = c.id
                      AND lm.deleted_for_everyone_at IS NULL
                    ORDER BY lm.id DESC
                    LIMIT 1
                ) AS last_message,
                (
                    SELECT COUNT(1)
                    FROM messages um
                    WHERE um.conversation_id = c.id
                      AND um.sender_id <> ?
                      AND um.deleted_for_everyone_at IS NULL
                      AND um.id NOT IN (
                          SELECT ms.message_id
                          FROM message_status ms
                          WHERE ms.user_id = ? AND ms.status = 'read'
                      )
                ) AS unread_count
            FROM conversations c
            JOIN conversation_members cm ON cm.conversation_id = c.id
            LEFT JOIN messages m ON m.conversation_id = c.id
            WHERE cm.user_id = ?
              AND (
                ? = '%%'
                OR LOWER(COALESCE(c.title, '')) LIKE ?
                OR EXISTS (
                    SELECT 1
                    FROM conversation_members cm2
                    JOIN users u2 ON u2.id = cm2.user_id
                    WHERE cm2.conversation_id = c.id
                      AND cm2.user_id <> ?
                      AND LOWER(u2.username) LIKE ?
                )
              )
            GROUP BY c.id
            ORDER BY COALESCE(MAX(m.created_at), c.updated_at) DESC
            """,
            (user_id, user_id, user_id, token, token, user_id, token),
        ).fetchall()

        conversations: list[dict[str, Any]] = []
        conv_ids = [int(row["id"]) for row in rows]
        participants_by_conv: dict[int, list[dict[str, Any]]] = defaultdict(list)
        if conv_ids:
            placeholders = ",".join("?" * len(conv_ids))
            participant_rows = conn.execute(
                f"""
                SELECT cm.conversation_id, u.id, u.username, u.is_online, u.last_seen_at, cm.role
                FROM conversation_members cm
                JOIN users u ON u.id = cm.user_id
                WHERE cm.conversation_id IN ({placeholders})
                ORDER BY LOWER(u.username)
                """,
                conv_ids,
            ).fetchall()
            for participant in participant_rows:
                participants_by_conv[int(participant["conversation_id"])].append(dict(participant))

        for row in rows:
            item = dict(row)
            participant_items = participants_by_conv.get(int(item["id"]), [])
            if item["type"] == "direct":
                peer = next(
                    (
                        p
                        for p in participant_items
                        if int(p["id"]) != int(user_id)
                    ),
                    None,
                )
                item["display_name"] = (
                    peer["username"] if peer else "Direct Chat"
                )
            else:
                item["display_name"] = item["title"] or "Group"
            item["participants"] = participant_items
            item["unread_count"] = int(item.get("unread_count") or 0)
            conversations.append(item)
    return conversations


def _message_row_to_payload(
    row: Any, viewer_user_id: int, participants_count: int
) -> dict[str, Any]:
    item = dict(row)
    status_rows = item.pop("_status_rows", [])
    item["is_deleted_for_me"] = bool(item.pop("deleted_for_me", 0))
    sent = True
    delivered = len(status_rows) >= max(1, participants_count - 1)
    read = any(s["status"] == "read" for s in status_rows)
    item["receipt"] = "✓ Sent"
    if delivered:
        item["receipt"] = "✓✓ Delivered"
    if read:
        item["receipt"] = "✓✓ Read"
    item["read_by"] = [status["username"] for status in status_rows if status["status"] == "read"]
    item["sent"] = sent
    item["viewer_user_id"] = viewer_user_id
    return item


def list_messages(conversation_id: int, viewer_user_id: int) -> list[dict[str, Any]]:
    with get_connection() as conn:
        participants_count = conn.execute(
            "SELECT COUNT(1) AS count FROM conversation_members WHERE conversation_id = ?",
            (conversation_id,),
        ).fetchone()["count"]
        rows = conn.execute(
            """
            SELECT
                m.id,
                m.conversation_id,
                m.sender_id,
                su.username AS sender_username,
                m.receiver_id,
                ru.username AS receiver_username,
                m.content,
                m.message_type,
                m.media_path,
                m.created_at,
                m.updated_at,
                m.edited_at,
                m.deleted_for_everyone_at,
                m.moderation_flagged,
                CASE
                  WHEN dm.id IS NULL THEN 0
                  ELSE 1
                END AS deleted_for_me
            FROM messages m
            JOIN users su ON su.id = m.sender_id
            LEFT JOIN users ru ON ru.id = m.receiver_id
            LEFT JOIN deleted_messages dm
              ON dm.message_id = m.id AND dm.user_id = ?
            WHERE m.conversation_id = ?
            ORDER BY m.id DESC
            LIMIT ?
            """,
            (viewer_user_id, conversation_id, MESSAGE_FETCH_LIMIT),
        ).fetchall()
        rows = list(reversed(rows))
        message_ids = [int(row["id"]) for row in rows if not int(row["deleted_for_me"])]
        status_by_message: dict[int, list[dict[str, Any]]] = defaultdict(list)
        if message_ids:
            placeholders = ",".join("?" * len(message_ids))
            status_rows = conn.execute(
                f"""
                SELECT ms.message_id, ms.status, ms.status_at, u.username
                FROM message_status ms
                JOIN users u ON u.id = ms.user_id
                WHERE ms.message_id IN ({placeholders})
                """,
                message_ids,
            ).fetchall()
            for status in status_rows:
                status_by_message[int(status["message_id"])].append(dict(status))

        items: list[dict[str, Any]] = []
        for row in rows:
            item = dict(row)
            if int(item.get("deleted_for_me") or 0):
                continue
            item["_status_rows"] = status_by_message.get(int(item["id"]), [])
            items.append(_message_row_to_payload(item, viewer_user_id, int(participants_count or 1)))
    return items


def mark_conversation_read(conversation_id: int, user_id: int) -> int | None:
    now = utc_now_iso()
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT m.id
            FROM messages m
            WHERE m.conversation_id = ?
              AND m.sender_id <> ?
              AND m.deleted_for_everyone_at IS NULL
              AND m.id NOT IN (
                  SELECT dm.message_id FROM deleted_messages dm WHERE dm.user_id = ?
              )
              AND m.id NOT IN (
                  SELECT ms.message_id
                  FROM message_status ms
                  WHERE ms.user_id = ? AND ms.status = 'read'
              )
            ORDER BY m.id ASC
            """,
            (conversation_id, user_id, user_id, user_id),
        ).fetchall()
        if not rows:
            return None
        latest_id = int(rows[-1]["id"])
        for row in rows:
            conn.execute(
                """
                INSERT INTO message_status (message_id, user_id, status, status_at)
                VALUES (?, ?, 'read', ?)
                ON CONFLICT(message_id, user_id)
                DO UPDATE SET status = excluded.status, status_at = excluded.status_at
                """,
                (int(row["id"]), user_id, now),
            )
    return latest_id


def create_message(
    conversation_id: int,
    sender_id: int,
    receiver_id: int | None,
    content: str,
    message_type: str = "text",
    media_path: str | None = None,
    moderation_flagged: bool = False,
) -> dict[str, Any]:
    now = utc_now_iso()
    with get_connection() as conn:
        cursor = conn.execute(
            """
            INSERT INTO messages (
                conversation_id,
                sender_id,
                receiver_id,
                content,
                message_type,
                media_path,
                created_at,
                moderation_flagged
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                conversation_id,
                sender_id,
                receiver_id,
                content,
                message_type,
                media_path,
                now,
                1 if moderation_flagged else 0,
            ),
        )
        message_id = int(cursor.lastrowid)
        conn.execute(
            """
            UPDATE conversations
            SET updated_at = ?
            WHERE id = ?
            """,
            (now, conversation_id),
        )
        participants = _conversation_participants(conn, conversation_id)
        for user_id in participants:
            if user_id == sender_id:
                continue
            conn.execute(
                """
                INSERT OR REPLACE INTO message_status (message_id, user_id, status, status_at)
                VALUES (?, ?, 'sent', ?)
                """,
                (message_id, user_id, now),
            )
        row = conn.execute(
            """
            SELECT
                m.id,
                m.conversation_id,
                m.sender_id,
                su.username AS sender_username,
                m.receiver_id,
                ru.username AS receiver_username,
                m.content,
                m.message_type,
                m.media_path,
                m.created_at,
                m.updated_at,
                m.edited_at,
                m.deleted_for_everyone_at,
                m.moderation_flagged
            FROM messages m
            JOIN users su ON su.id = m.sender_id
            LEFT JOIN users ru ON ru.id = m.receiver_id
            WHERE m.id = ?
            """,
            (message_id,),
        ).fetchone()
    item = dict(row) if row else {}
    item["receipt"] = "✓ Sent"
    item["read_by"] = []
    item["is_deleted_for_me"] = False
    return item


def update_message_status(message_id: int, user_id: int, status: str) -> None:
    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO message_status (message_id, user_id, status, status_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(message_id, user_id)
            DO UPDATE SET status = excluded.status, status_at = excluded.status_at
            """,
            (message_id, user_id, status, utc_now_iso()),
        )


def edit_message_content(
    message_id: int, sender_id: int, new_content: str
) -> dict[str, Any] | None:
    now = utc_now_iso()
    with get_connection() as conn:
        row = conn.execute(
            "SELECT id, sender_id FROM messages WHERE id = ? AND deleted_for_everyone_at IS NULL",
            (message_id,),
        ).fetchone()
        if not row or int(row["sender_id"]) != int(sender_id):
            return None
        conn.execute(
            """
            UPDATE messages
            SET content = ?, edited_at = ?, updated_at = ?
            WHERE id = ?
            """,
            (new_content, now, now, message_id),
        )
        updated = conn.execute(
            """
            SELECT
                m.id,
                m.conversation_id,
                m.sender_id,
                su.username AS sender_username,
                m.receiver_id,
                ru.username AS receiver_username,
                m.content,
                m.message_type,
                m.media_path,
                m.created_at,
                m.updated_at,
                m.edited_at,
                m.deleted_for_everyone_at,
                m.moderation_flagged
            FROM messages m
            JOIN users su ON su.id = m.sender_id
            LEFT JOIN users ru ON ru.id = m.receiver_id
            WHERE m.id = ?
            """,
            (message_id,),
        ).fetchone()
    return dict(updated) if updated else None


def delete_message_for_me(message_id: int, user_id: int) -> bool:
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT m.id
            FROM messages m
            JOIN conversation_members cm ON cm.conversation_id = m.conversation_id
            WHERE m.id = ? AND cm.user_id = ?
            """,
            (message_id, user_id),
        ).fetchone()
        if not row:
            return False
        conn.execute(
            """
            INSERT OR IGNORE INTO deleted_messages (message_id, user_id, deleted_at)
            VALUES (?, ?, ?)
            """,
            (message_id, user_id, utc_now_iso()),
        )
    return True


def delete_message_for_everyone(message_id: int, sender_id: int) -> dict[str, Any] | None:
    now = utc_now_iso()
    with get_connection() as conn:
        row = conn.execute(
            "SELECT id, sender_id, conversation_id, media_path FROM messages WHERE id = ?",
            (message_id,),
        ).fetchone()
        if not row or int(row["sender_id"]) != int(sender_id):
            return None

        conversation_id = int(row["conversation_id"])
        media_path = row["media_path"]

        conn.execute("DELETE FROM messages WHERE id = ?", (message_id,))
        conn.execute(
            """
            UPDATE conversations
            SET updated_at = ?
            WHERE id = ?
            """,
            (now, conversation_id),
        )
    return {
        "message_id": message_id,
        "conversation_id": conversation_id,
        "media_path": media_path,
    }


def search_messages(conversation_id: int, user_id: int, keyword: str) -> list[dict[str, Any]]:
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT
                m.id,
                m.conversation_id,
                m.sender_id,
                su.username AS sender_username,
                m.content,
                m.message_type,
                m.media_path,
                m.created_at,
                m.edited_at
            FROM messages m
            JOIN users su ON su.id = m.sender_id
            WHERE m.conversation_id = ?
              AND m.deleted_for_everyone_at IS NULL
              AND LOWER(COALESCE(m.content, '')) LIKE ?
              AND m.id NOT IN (
                SELECT dm.message_id
                FROM deleted_messages dm
                WHERE dm.user_id = ?
              )
            ORDER BY m.id DESC
            """,
            (conversation_id, f"%{keyword.lower().strip()}%", user_id),
        ).fetchall()
    return [dict(row) for row in rows]


def members_of_conversation(conversation_id: int) -> list[dict[str, Any]]:
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT u.id, u.username, u.is_online, u.last_seen_at, cm.role
            FROM conversation_members cm
            JOIN users u ON u.id = cm.user_id
            WHERE cm.conversation_id = ?
            ORDER BY LOWER(u.username)
            """,
            (conversation_id,),
        ).fetchall()
    return [dict(row) for row in rows]


def log_moderation_action(
    actor_user_id: int | None,
    action: str,
    reason: str,
    original_excerpt: str,
    cleaned_excerpt: str,
    message_id: int | None = None,
) -> None:
    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO moderation_logs (
                message_id,
                actor_user_id,
                action,
                reason,
                original_excerpt,
                cleaned_excerpt,
                created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                message_id,
                actor_user_id,
                action,
                reason,
                original_excerpt[:400],
                cleaned_excerpt[:400],
                utc_now_iso(),
            ),
        )


def log_call_event(caller_id: int, callee_id: int, status: str, call_type: str = "voice") -> bool:
    from datetime import datetime
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT started_at, status FROM call_logs
            WHERE caller_id = ? AND callee_id = ?
            ORDER BY id DESC LIMIT 1
            """,
            (caller_id, callee_id),
        ).fetchone()
        if row and row["status"] == status:
            try:
                latest_time = datetime.fromisoformat(row["started_at"])
                now_time = datetime.fromisoformat(utc_now_iso())
                if (now_time - latest_time).total_seconds() < 5.0:
                    return False
            except Exception:
                pass

        conn.execute(
            """
            INSERT INTO call_logs (caller_id, callee_id, status, started_at, ended_at, call_type)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                caller_id,
                callee_id,
                status,
                utc_now_iso(),
                utc_now_iso() if status in {"missed", "rejected", "ended"} else None,
                call_type,
            ),
        )
        return True


def get_call_history(user_id: int) -> list[dict[str, Any]]:
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT cl.id, cl.caller_id, cl.callee_id, cl.status, cl.started_at, cl.ended_at, cl.call_type,
                   u1.username AS caller_username,
                   u2.username AS callee_username
            FROM call_logs cl
            JOIN users u1 ON u1.id = cl.caller_id
            JOIN users u2 ON u2.id = cl.callee_id
            WHERE cl.caller_id = ? OR cl.callee_id = ?
            ORDER BY cl.id DESC
            LIMIT 100
            """,
            (user_id, user_id),
        ).fetchall()
        
        result = []
        for row in rows:
            item = dict(row)
            if int(item["caller_id"]) == user_id:
                item["is_caller"] = True
                item["partner_username"] = item["callee_username"]
            else:
                item["is_caller"] = False
                item["partner_username"] = item["caller_username"]
            result.append(item)
        return result
