# Pulse Chat App (FastAPI + WebSocket + WebRTC)

A complete chat web app with:
- username/password authentication
- real-time multi-user chat (direct and group)
- browser-recorded voice messages with playback
- auto-connect after login with Connected/Disconnected status
- WebRTC voice and video calls
- file and image uploads
- message search, edit, and delete

## Quick Start

From the project folder:

```powershell
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000).

For development with auto-reload, add `--reload`:

```powershell
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

### VS Code

- Press `F5` and choose **Run FastAPI Chat App**, or
- Run task **Start Chat App** from `Terminal -> Run Task`.

## Use on Another Device (LAN)

1. Start the server with `--host 0.0.0.0`.
2. On the host machine, run `ipconfig` and note the IPv4 address (e.g. `192.168.1.10`).
3. On another device on the same network, open `http://192.168.1.10:8000`.
4. Allow Windows Firewall access on **Private networks** if prompted.

## How to Use

1. Sign up, then log in (chat and signaling WebSockets connect automatically).
2. Create a **New Chat** (direct) or **New Group**.
3. Send text, emoji, files, or voice messages.
4. Use **Call** / **Video Call** in direct chats.
5. Open the **Calls** tab for call history.

To test with two users, open two browser windows and log in with different accounts.

## Main Endpoints

- `GET /` — web UI
- `POST /auth/signup`, `POST /auth/login`
- `GET /users`, `GET /conversations`, `GET /conversations/{id}/messages`
- `POST /messages/upload`
- `GET /calls`
- `GET /config/ice`
- `WS /ws?username=...&token=...`
- `WS /ws/signaling?username=...&token=...`

## Notes

- Messages and users are stored in SQLite (`chat.db`).
- Uploads are saved under `static/uploads/`.
- WebRTC uses public STUN (`stun:stun.l.google.com:19302`) by default.
- Optional: set `PULSE_ICE_SERVERS_JSON` and `PULSE_CORS_ORIGINS` environment variables.
