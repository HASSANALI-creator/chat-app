from __future__ import annotations
import json
import os

from pathlib import Path
from uuid import uuid4

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile, WebSocket, WebSocketDisconnect, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.auth_routes import router as auth_router
from app.chat_repository import (
    add_group_member,
    create_group_conversation,
    create_message,
    create_or_get_direct_conversation,
    delete_message_for_everyone,
    delete_message_for_me,
    edit_message_content,
    get_user_by_username,
    is_group_admin,
    is_member,
    list_conversations_for_user,
    list_messages,
    list_users,
    mark_conversation_read,
    log_call_event,
    get_call_history,
    log_moderation_action,
    mark_user_online,
    members_of_conversation,
    remove_group_member,
    search_messages,
    update_message_status,
)
from app.connection_manager import ConnectionManager
from app.database import init_db
from app.moderation import moderate_message
from app.session_store import session_store
from app.signaling_manager import SignalingManager

app = FastAPI(title="Pulse Chat - WhatsApp Style")
manager = ConnectionManager()
signaling_manager = SignalingManager()
BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "static"
UPLOADS_DIR = STATIC_DIR / "uploads"
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
MAX_UPLOAD_BYTES = 20 * 1024 * 1024
CORS_ORIGINS = [origin.strip() for origin in os.getenv("PULSE_CORS_ORIGINS", "*").split(",") if origin.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS or ["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
app.include_router(auth_router)


class DirectConversationRequest(BaseModel):
    username: str = Field(..., min_length=1)
    token: str = Field(..., min_length=8)
    target_username: str = Field(..., min_length=1)


class GroupConversationRequest(BaseModel):
    username: str = Field(..., min_length=1)
    token: str = Field(..., min_length=8)
    title: str = Field(..., min_length=2, max_length=80)
    members: list[str] = Field(default_factory=list)


class GroupMemberRequest(BaseModel):
    username: str = Field(..., min_length=1)
    token: str = Field(..., min_length=8)
    target_username: str = Field(..., min_length=1)


@app.on_event("startup")
def on_startup() -> None:
    init_db()


@app.get("/")
async def root() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


def _require_session(username: str, token: str) -> dict:
    if not session_store.is_valid(token=token, username=username):
        raise HTTPException(status_code=401, detail="Invalid or expired session token.")
    user = get_user_by_username(username.strip())
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    return user


def _allowed_message_type(upload: UploadFile) -> str:
    content_type = (upload.content_type or "").lower()
    suffix = Path(upload.filename or "").suffix.lower()
    if content_type.startswith("image/") or suffix in {".png", ".jpg", ".jpeg", ".gif", ".webp"}:
        return "image"
    if content_type.startswith("audio/") or suffix in {".webm", ".ogg", ".wav", ".mp3", ".m4a"}:
        return "voice"
    return "file"


def _extension_for_upload(upload: UploadFile) -> str:
    suffix = Path(upload.filename or "").suffix.lower()
    if suffix:
        return suffix
    content_type = (upload.content_type or "").lower()
    if "webm" in content_type:
        return ".webm"
    if "ogg" in content_type:
        return ".ogg"
    if "wav" in content_type:
        return ".wav"
    if "mpeg" in content_type or "mp3" in content_type:
        return ".mp3"
    if "mp4" in content_type or "aac" in content_type:
        return ".m4a"
    if content_type.startswith("image/jpeg"):
        return ".jpg"
    if content_type.startswith("image/png"):
        return ".png"
    if content_type.startswith("image/webp"):
        return ".webp"
    if content_type.startswith("image/gif"):
        return ".gif"
    return ".bin"


async def _send_conversation_event(conversation_id: int, payload: dict, except_username: str | None = None) -> None:
    for member in members_of_conversation(conversation_id):
        username = str(member["username"])
        if except_username and username == except_username:
            continue
        await manager.send_to_user(username, payload)


async def _send_refresh(conversation_id: int) -> None:
    payload = {"type": "conversation_refresh", "data": {"conversation_id": conversation_id}}
    await _send_conversation_event(conversation_id, payload)


async def _broadcast_presence(username: str, online: bool) -> None:
    user = get_user_by_username(username)
    if not user:
        return
    await manager.broadcast(
        {
            "type": "presence",
            "data": {
                "username": username,
                "is_online": 1 if online else 0,
                "last_seen_at": user.get("last_seen_at"),
            },
        }
    )


def _remove_local_media(media_path: str | None) -> None:
    if not media_path:
        return
    if not media_path.startswith("/static/uploads/"):
        return
    filename = media_path.removeprefix("/static/uploads/").strip()
    if not filename:
        return
    target = UPLOADS_DIR / filename
    try:
        target.unlink(missing_ok=True)
    except OSError:
        return


def _load_ice_servers() -> list[dict]:
    default_servers = [{"urls": "stun:stun.l.google.com:19302"}]
    raw = os.getenv("PULSE_ICE_SERVERS_JSON", "").strip()
    if not raw:
        return default_servers
    try:
        parsed = json.loads(raw)
    except Exception:
        return default_servers
    if not isinstance(parsed, list):
        return default_servers
    cleaned: list[dict] = []
    for item in parsed:
        if not isinstance(item, dict):
            continue
        urls = item.get("urls")
        if not urls:
            continue
        entry: dict = {"urls": urls}
        if isinstance(item.get("username"), str):
            entry["username"] = item["username"]
        if isinstance(item.get("credential"), str):
            entry["credential"] = item["credential"]
        cleaned.append(entry)
    return cleaned or default_servers


@app.get("/health")
async def health_check() -> dict:
    return {"status": "ok", "active_connections": len(manager.active_connections)}


@app.get("/config/ice")
async def config_ice() -> dict:
    return {"iceServers": _load_ice_servers()}


@app.get("/users")
async def users(username: str = Query(...), token: str = Query(...)) -> dict:
    _require_session(username, token)
    return {"items": list_users()}


@app.get("/conversations")
async def conversations(
    username: str = Query(...),
    token: str = Query(...),
    search: str = Query("", max_length=80),
) -> dict:
    user = _require_session(username, token)
    items = list_conversations_for_user(int(user["id"]), search=search)
    return {"items": items}


@app.post("/conversations/direct")
async def create_direct_conversation(payload: DirectConversationRequest) -> dict:
    current_user = _require_session(payload.username, payload.token)
    target_user = get_user_by_username(payload.target_username.strip())
    if not target_user:
        raise HTTPException(status_code=404, detail="Target user not found.")
    if int(target_user["id"]) == int(current_user["id"]):
        raise HTTPException(status_code=400, detail="Cannot create a direct chat with yourself.")
    conversation = create_or_get_direct_conversation(
        int(current_user["id"]),
        int(target_user["id"]),
    )
    await _send_refresh(int(conversation["id"]))
    return {"item": conversation}


@app.post("/conversations/group")
async def create_group(payload: GroupConversationRequest) -> dict:
    creator = _require_session(payload.username, payload.token)
    target_ids: list[int] = []
    for username in payload.members:
        user = get_user_by_username(username.strip())
        if user:
            target_ids.append(int(user["id"]))
    conversation = create_group_conversation(int(creator["id"]), payload.title, target_ids)
    await _send_refresh(int(conversation["id"]))
    return {"item": conversation}


@app.post("/conversations/group/{conversation_id}/members")
async def add_member(conversation_id: int, payload: GroupMemberRequest) -> dict:
    actor = _require_session(payload.username, payload.token)
    if not is_group_admin(conversation_id, int(actor["id"])):
        raise HTTPException(status_code=403, detail="Only group admin can add members.")
    target = get_user_by_username(payload.target_username.strip())
    if not target:
        raise HTTPException(status_code=404, detail="Target user not found.")
    add_group_member(conversation_id, int(target["id"]))
    await _send_refresh(conversation_id)
    return {"message": "Member added."}


@app.delete("/conversations/group/{conversation_id}/members/{target_username}")
async def remove_member(
    conversation_id: int,
    target_username: str,
    username: str = Query(...),
    token: str = Query(...),
) -> dict:
    actor = _require_session(username, token)
    if not is_group_admin(conversation_id, int(actor["id"])):
        raise HTTPException(status_code=403, detail="Only group admin can remove members.")
    target = get_user_by_username(target_username.strip())
    if not target:
        raise HTTPException(status_code=404, detail="Target user not found.")
    remove_group_member(conversation_id, int(target["id"]))
    await _send_refresh(conversation_id)
    return {"message": "Member removed."}


@app.get("/conversations/{conversation_id}/messages")
async def conversation_messages(
    conversation_id: int,
    username: str = Query(...),
    token: str = Query(...),
) -> dict:
    user = _require_session(username, token)
    if not is_member(conversation_id, int(user["id"])):
        raise HTTPException(status_code=403, detail="You are not a participant in this conversation.")
    items = list_messages(conversation_id, int(user["id"]))
    return {"items": items}


@app.get("/conversations/{conversation_id}/search")
async def conversation_search(
    conversation_id: int,
    keyword: str = Query(..., min_length=1),
    username: str = Query(...),
    token: str = Query(...),
) -> dict:
    user = _require_session(username, token)
    if not is_member(conversation_id, int(user["id"])):
        raise HTTPException(status_code=403, detail="You are not a participant in this conversation.")
    return {"items": search_messages(conversation_id, int(user["id"]), keyword)}


@app.post("/messages/upload")
async def upload_message_media(
    file: UploadFile = File(...),
    conversation_id: int = Form(...),
    username: str = Form(...),
    token: str = Form(...),
    duration_seconds: int = Form(0),
) -> dict:
    user = _require_session(username, token)
    if not is_member(conversation_id, int(user["id"])):
        raise HTTPException(status_code=403, detail="You are not a participant in this conversation.")

    message_type = _allowed_message_type(file)
    extension = _extension_for_upload(file)
    destination_name = f"{uuid4().hex}{extension}"
    destination = UPLOADS_DIR / destination_name
    total_size = 0
    with destination.open("wb") as handle:
        while True:
            chunk = await file.read(1024 * 1024)
            if not chunk:
                break
            total_size += len(chunk)
            if total_size > MAX_UPLOAD_BYTES:
                destination.unlink(missing_ok=True)
                raise HTTPException(status_code=413, detail="File too large. Max size is 20 MB.")
            handle.write(chunk)
    await file.close()
    if total_size == 0:
        destination.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="File is empty.")

    participants = members_of_conversation(conversation_id)
    receiver_id = None
    if len(participants) == 2:
        peer = next((p for p in participants if int(p["id"]) != int(user["id"])), None)
        receiver_id = int(peer["id"]) if peer else None

    media_path = f"/static/uploads/{destination_name}"
    display_content = file.filename or "Media"
    if message_type == "voice":
        safe_seconds = max(0, int(duration_seconds or 0))
        if safe_seconds > 0:
            mins = safe_seconds // 60
            secs = safe_seconds % 60
            display_content = f"Voice message ({mins}:{secs:02d})"
        else:
            display_content = "Voice message"

    message = create_message(
        conversation_id=conversation_id,
        sender_id=int(user["id"]),
        receiver_id=receiver_id,
        content=display_content,
        message_type=message_type,
        media_path=media_path,
        moderation_flagged=False,
    )
    await _send_conversation_event(conversation_id, {"type": "message_new", "data": message})
    return {"item": message}


@app.get("/calls")
async def calls(username: str = Query(...), token: str = Query(...)) -> dict:
    user = _require_session(username, token)
    return {"items": get_call_history(int(user["id"]))}


@app.websocket("/ws")
async def websocket_chat(
    websocket: WebSocket,
    username: str = Query(..., min_length=1),
    token: str = Query(..., min_length=8),
) -> None:
    if not session_store.is_valid(token=token, username=username):
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return
    user = get_user_by_username(username)
    if not user:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return
    await manager.connect(username, websocket)
    mark_user_online(username, True)
    await _broadcast_presence(username, True)

    try:
        while True:
            payload = await websocket.receive_json()
            if not isinstance(payload, dict):
                await websocket.send_json({"type": "error", "data": {"message": "Payload must be object."}})
                continue
            action = str(payload.get("action") or "").strip()
            conversation_id = int(payload.get("conversation_id") or 0)

            if action == "typing":
                if conversation_id <= 0 or not is_member(conversation_id, int(user["id"])):
                    continue
                await _send_conversation_event(
                    conversation_id,
                    {
                        "type": "typing",
                        "data": {
                            "conversation_id": conversation_id,
                            "username": username,
                            "is_typing": bool(payload.get("is_typing")),
                        },
                    },
                    except_username=username,
                )
                continue

            if action in {"mark_read", "mark_conversation_read"}:
                target_conversation_id = conversation_id
                if action == "mark_conversation_read":
                    if target_conversation_id <= 0 or not is_member(target_conversation_id, int(user["id"])):
                        continue
                    latest_id = mark_conversation_read(target_conversation_id, int(user["id"]))
                    if latest_id:
                        await _send_conversation_event(
                            target_conversation_id,
                            {
                                "type": "receipt_update",
                                "data": {
                                    "conversation_id": target_conversation_id,
                                    "message_id": latest_id,
                                    "status": "read",
                                    "reader_username": username,
                                },
                            },
                        )
                    continue

                message_id = int(payload.get("message_id") or 0)
                if message_id > 0 and target_conversation_id > 0:
                    update_message_status(message_id, int(user["id"]), "read")
                    await _send_conversation_event(
                        target_conversation_id,
                        {
                            "type": "receipt_update",
                            "data": {
                                "conversation_id": target_conversation_id,
                                "message_id": message_id,
                                "status": "read",
                                "reader_username": username,
                            },
                        },
                    )
                continue

            if action == "edit_message":
                message_id = int(payload.get("message_id") or 0)
                content = str(payload.get("content") or "").strip()
                if not content:
                    continue
                moderated = moderate_message(content)
                if moderated.blocked:
                    log_moderation_action(
                        actor_user_id=int(user["id"]),
                        action="message_blocked",
                        reason="Blocked words threshold reached during edit.",
                        original_excerpt=content,
                        cleaned_excerpt="",
                        message_id=message_id,
                    )
                    await websocket.send_json({"type": "moderation", "data": {"message": "Edit blocked by moderation policy."}})
                    continue
                edited = edit_message_content(message_id, int(user["id"]), moderated.clean_text)
                if not edited:
                    await websocket.send_json({"type": "error", "data": {"message": "Cannot edit this message."}})
                    continue
                await _send_conversation_event(
                    int(edited["conversation_id"]),
                    {"type": "message_update", "data": edited},
                )
                continue

            if action == "delete_message":
                message_id = int(payload.get("message_id") or 0)
                mode = str(payload.get("mode") or "me").lower()
                if mode == "everyone":
                    deleted = delete_message_for_everyone(message_id, int(user["id"]))
                    if not deleted:
                        await websocket.send_json({"type": "error", "data": {"message": "Cannot delete for everyone."}})
                        continue
                    _remove_local_media(str(deleted.get("media_path") or ""))
                    await _send_conversation_event(
                        int(deleted["conversation_id"]),
                        {
                            "type": "message_delete",
                            "data": {
                                "message_id": int(deleted["message_id"]),
                                "mode": "everyone",
                                "conversation_id": int(deleted["conversation_id"]),
                            },
                        },
                    )
                else:
                    ok = delete_message_for_me(message_id, int(user["id"]))
                    if ok:
                        await websocket.send_json(
                            {
                                "type": "message_delete",
                                "data": {
                                    "message_id": message_id,
                                    "mode": "me",
                                    "conversation_id": conversation_id,
                                },
                            }
                        )
                continue

            if action == "send_message":
                if conversation_id <= 0 or not is_member(conversation_id, int(user["id"])):
                    await websocket.send_json({"type": "error", "data": {"message": "Conversation not found or no access."}})
                    continue
                raw_content = str(payload.get("content") or "").strip()
                message_type = str(payload.get("message_type") or "text").strip().lower()
                if message_type not in {"text", "emoji", "image", "file", "voice"}:
                    message_type = "text"
                if not raw_content and message_type in {"text", "emoji"}:
                    continue

                moderated = moderate_message(raw_content) if message_type in {"text", "emoji"} else None
                if moderated and moderated.blocked:
                    log_moderation_action(
                        actor_user_id=int(user["id"]),
                        action="message_blocked",
                        reason="Blocked words threshold reached.",
                        original_excerpt=raw_content,
                        cleaned_excerpt="",
                    )
                    await websocket.send_json({"type": "moderation", "data": {"message": "Message blocked due to inappropriate content."}})
                    continue
                if moderated and moderated.flagged:
                    log_moderation_action(
                        actor_user_id=int(user["id"]),
                        action="message_sanitized",
                        reason="Bad words masked.",
                        original_excerpt=raw_content,
                        cleaned_excerpt=moderated.clean_text,
                    )

                participants = members_of_conversation(conversation_id)
                receiver_id = None
                if len(participants) == 2:
                    peer = next((p for p in participants if int(p["id"]) != int(user["id"])), None)
                    receiver_id = int(peer["id"]) if peer else None

                message = create_message(
                    conversation_id=conversation_id,
                    sender_id=int(user["id"]),
                    receiver_id=receiver_id,
                    content=(moderated.clean_text if moderated else raw_content),
                    message_type=message_type,
                    media_path=str(payload.get("media_path") or "") or None,
                    moderation_flagged=bool(moderated.flagged) if moderated else False,
                )

                online_set = set(manager.online_users())
                for member in participants:
                    member_id = int(member["id"])
                    member_username = str(member["username"])
                    if member_id == int(user["id"]):
                        continue
                    if member_username in online_set:
                        update_message_status(int(message["id"]), member_id, "delivered")

                await _send_conversation_event(conversation_id, {"type": "message_new", "data": message})
                continue

            await websocket.send_json({"type": "error", "data": {"message": "Unsupported action."}})
    except WebSocketDisconnect:
        manager.disconnect(username, websocket)
        if username not in manager.online_users():
            mark_user_online(username, False)
            await _broadcast_presence(username, False)


@app.websocket("/ws/signaling")
async def websocket_signaling(
    websocket: WebSocket,
    username: str = Query(..., min_length=1),
    token: str = Query(..., min_length=8),
) -> None:
    if not session_store.is_valid(token=token, username=username):
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return
    await signaling_manager.connect(username, websocket)
    try:
        while True:
            payload = await websocket.receive_json()
            if not isinstance(payload, dict):
                await websocket.send_json({"type": "signal-error", "data": {"message": "Invalid signaling payload."}})
                continue
            signal_type = str(payload.get("type") or "").strip()
            target = str(payload.get("target") or "").strip()
            data = payload.get("data", {})
            if not signal_type or not target:
                await websocket.send_json({"type": "signal-error", "data": {"message": "Signal must include type and target."}})
                continue
            valid_types = {"offer", "answer", "ice-candidate", "ringing", "call-busy", "call-declined", "call-missed", "end-call"}
            if signal_type not in valid_types:
                await websocket.send_json({"type": "signal-error", "data": {"message": "Unsupported signal type."}})
                continue
            if signal_type in {"offer", "answer"}:
                if not isinstance(data, dict):
                    await websocket.send_json({"type": "signal-error", "data": {"message": "Invalid SDP payload."}})
                    continue
                if not str(data.get("sdp") or "").strip() or not str(data.get("type") or "").strip():
                    await websocket.send_json({"type": "signal-error", "data": {"message": "Invalid SDP payload."}})
                    continue
            if signal_type == "ice-candidate":
                if not isinstance(data, dict) or not isinstance(data.get("candidate"), dict):
                    await websocket.send_json({"type": "signal-error", "data": {"message": "Invalid ICE candidate payload."}})
                    continue
            delivered = await signaling_manager.send_to(
                target,
                {
                    "type": signal_type,
                    "from": username,
                    "data": data if isinstance(data, dict) else {},
                },
            )
            if signal_type in {"call-missed", "call-declined", "end-call"}:
                caller = get_user_by_username(username)
                callee = get_user_by_username(target)
                status_map = {
                    "call-missed": "missed",
                    "call-declined": "rejected",
                    "end-call": "ended",
                }
                if caller and callee:
                    call_type = data.get("callType", "voice")
                    duration = int(data.get("duration", 0))
                    logged = log_call_event(
                        int(caller["id"]),
                        int(callee["id"]),
                        status_map[signal_type],
                        call_type,
                    )
                    if logged:
                        conversation = create_or_get_direct_conversation(int(caller["id"]), int(callee["id"]))
                        conversation_id = int(conversation["id"])
                        if status_map[signal_type] == "missed":
                            content = f"Missed {call_type} call"
                        elif status_map[signal_type] == "rejected":
                            content = f"Declined {call_type} call"
                        elif status_map[signal_type] == "ended":
                            if duration > 0:
                                mins = duration // 60
                                secs = duration % 60
                                dur_str = f"{mins}:{secs:02d}"
                                content = f"{call_type.capitalize()} call ({dur_str})"
                            else:
                                content = f"{call_type.capitalize()} call"
                        else:
                            content = None

                        if content:
                            msg = create_message(
                                conversation_id=conversation_id,
                                sender_id=int(caller["id"]),
                                receiver_id=int(callee["id"]),
                                content=content,
                                message_type="system",
                            )
                            await _send_conversation_event(conversation_id, {"type": "message_new", "data": msg})
            if not delivered:
                await websocket.send_json({"type": "signal-error", "data": {"message": f"User '{target}' is not available."}})
    except WebSocketDisconnect:
        signaling_manager.disconnect(username)
