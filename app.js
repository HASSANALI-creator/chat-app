const els = {
  authOverlay: document.getElementById("authOverlay"),
  authStatus: document.getElementById("authStatus"),
  usernameInput: document.getElementById("usernameInput"),
  passwordInput: document.getElementById("passwordInput"),
  signupBtn: document.getElementById("signupBtn"),
  loginBtn: document.getElementById("loginBtn"),
  profileName: document.getElementById("profileName"),
  profileState: document.getElementById("profileState"),
  themeBtn: document.getElementById("themeBtn"),
  chatSearchInput: document.getElementById("chatSearchInput"),
  chatList: document.getElementById("chatList"),
  newDirectBtn: document.getElementById("newDirectBtn"),
  newGroupBtn: document.getElementById("newGroupBtn"),
  logoutBtn: document.getElementById("logoutBtn"),
  chatTitle: document.getElementById("chatTitle"),
  chatPresence: document.getElementById("chatPresence"),
  voiceCallBtn: document.getElementById("voiceCallBtn"),
  videoCallBtn: document.getElementById("videoCallBtn"),
  searchInChatBtn: document.getElementById("searchInChatBtn"),
  toggleSidebarBtn: document.getElementById("toggleSidebarBtn"),
  sidebar: document.getElementById("sidebar"),
  messages: document.getElementById("messages"),
  typingIndicator: document.getElementById("typingIndicator"),
  messageInput: document.getElementById("messageInput"),
  emojiBtn: document.getElementById("emojiBtn"),
  sendBtn: document.getElementById("sendBtn"),
  fileInput: document.getElementById("fileInput"),
  uploadBtn: document.getElementById("uploadBtn"),
  voiceBtn: document.getElementById("voiceBtn"),
  deleteForMeBtn: document.getElementById("deleteForMeBtn"),
  deleteForEveryoneBtn: document.getElementById("deleteForEveryoneBtn"),
  editMsgBtn: document.getElementById("editMsgBtn"),
  systemLog: document.getElementById("systemLog"),
  incomingCallModal: document.getElementById("incomingCallModal"),
  incomingCallText: document.getElementById("incomingCallText"),
  acceptCallBtn: document.getElementById("acceptCallBtn"),
  rejectCallBtn: document.getElementById("rejectCallBtn"),
  localVideo: document.getElementById("localVideo"),
  remoteVideo: document.getElementById("remoteVideo"),
  callState: document.getElementById("callState"),
  callTimer: document.getElementById("callTimer"),
  endCallBtn: document.getElementById("endCallBtn"),
  callPanel: document.getElementById("callPanel"),
  toggleCallPanelBtn: document.getElementById("toggleCallPanelBtn"),
  msgOptionsModal: document.getElementById("msgOptionsModal"),
  optCopyBtn: document.getElementById("optCopyBtn"),
  optDeleteMeBtn: document.getElementById("optDeleteMeBtn"),
  optDeleteEveryoneBtn: document.getElementById("optDeleteEveryoneBtn"),
  closeMsgOptionsBtn: document.getElementById("closeMsgOptionsBtn"),
  closeSidebarBtn: document.getElementById("closeSidebarBtn"),

  // Newly Added Elements:
  tabChatsBtn: document.getElementById("tabChatsBtn"),
  tabCallsBtn: document.getElementById("tabCallsBtn"),
  chatActionsSection: document.getElementById("chatActionsSection"),
  callList: document.getElementById("callList"),
  voiceCallUi: document.getElementById("voiceCallUi"),
  videoGrid: document.getElementById("videoGrid"),
  voiceCallAvatar: document.getElementById("voiceCallAvatar"),
  remoteAudio: document.getElementById("remoteAudio"),
  btnToggleMic: document.getElementById("btnToggleMic"),
  btnToggleVideo: document.getElementById("btnToggleVideo"),
  btnToggleSpeaker: document.getElementById("btnToggleSpeaker"),
  btnToggleFullscreen: document.getElementById("btnToggleFullscreen"),
  incomingCallAvatar: document.getElementById("incomingCallAvatar"),
  incomingCallTitle: document.getElementById("incomingCallTitle"),
  callPanelTitle: document.getElementById("callPanelTitle"),
  voicePreviewBar: document.getElementById("voicePreviewBar"),
  voicePreviewAudio: document.getElementById("voicePreviewAudio"),
  voicePreviewSendBtn: document.getElementById("voicePreviewSendBtn"),
  voicePreviewDeleteBtn: document.getElementById("voicePreviewDeleteBtn"),
  voicePreviewMeta: document.getElementById("voicePreviewMeta"),
};

function createFallbackElement(key) {
  const lower = key.toLowerCase();
  if (lower.includes("video")) return document.createElement("video");
  if (lower.includes("audio")) return document.createElement("audio");
  if (lower.includes("input")) return document.createElement("input");
  if (lower.includes("btn") || lower.includes("button")) return document.createElement("button");
  return document.createElement("div");
}

Object.keys(els).forEach((key) => {
  if (!els[key]) {
    els[key] = createFallbackElement(key);
  }
});

const LS_USER = "pulse_user";
const LS_TOKEN = "pulse_token";
const LS_THEME = "pulse_theme";
let rtcConfig = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };

const state = {
  username: "",
  token: "",
  ws: null,
  signalWs: null,
  chatReconnectTimer: null,
  signalReconnectTimer: null,
  chatReconnectDelay: 1200,
  signalReconnectDelay: 1200,
  reconnectMaxDelay: 10000,
  usersByUsername: new Map(),
  currentUserId: null,
  conversations: [],
  selectedConversationId: null,
  selectedMessageId: null,
  messagesByConversation: new Map(),
  typingTimer: null,
  incomingTypingMap: new Map(),
  mediaRecorder: null,
  recordingStream: null,
  recordingChunks: [],
  recordingStartedAt: null,
  pendingVoicePreview: null,
  peerConnection: null,
  localStream: null,
  callTarget: "",
  callOfferSentAt: null,
  missedCallTimeout: null,
  pendingCallFrom: "",
  pendingOffer: null,
  callStartedAt: null,
  callTimerHandle: null,
  connectionLostTimeout: null,
  iceRestartAttempts: 0,

  // WebRTC Call Settings:
  callType: "voice",          // 'voice' or 'video'
  micMuted: false,            // audio tracks active
  cameraOff: false,           // video tracks active
  speakerMuted: false,        // remote output audio muted
  pendingIceCandidates: [],   // queue of ICE candidates before remote sdp is set
  currentTab: "chats",        // 'chats' or 'calls'
  remoteStream: null,
  networkRetryAttempts: 0,
  networkRetryTimer: null,
};

let refreshConversationsTimer = null;

if (typeof CallMedia !== "undefined") {
  CallMedia.setLogger((category, message) => logSystem(`[${category}] ${message}`));
}

function capitalizeWord(value) {
  const text = String(value || "");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
}

function logSystem(text) {
  if (!els.systemLog) return;
  const item = document.createElement("div");
  item.textContent = `${new Date().toLocaleTimeString()} • ${text}`;
  els.systemLog.prepend(item);
  while (els.systemLog.childNodes.length > 40) {
    els.systemLog.removeChild(els.systemLog.lastChild);
  }
}

function formatDuration(secondsRaw) {
  const total = Math.max(0, Number(secondsRaw || 0));
  const mm = String(Math.floor(total / 60)).padStart(2, "0");
  const ss = String(total % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function logVoiceEvent(text) {
  logSystem(`Voice: ${text}`);
  if (typeof CallMedia !== "undefined") CallMedia.log("voice", text);
}

function logCallEvent(text) {
  logSystem(`Call: ${text}`);
  if (typeof CallMedia !== "undefined") CallMedia.log("call", text);
}

function logCallState(stateLabel, detail = null) {
  const suffix = detail ? ` (${JSON.stringify(detail)})` : "";
  logCallEvent(`State: ${stateLabel}${suffix}`);
}

function clearVoicePreview() {
  if (state.pendingVoicePreview?.url) {
    URL.revokeObjectURL(state.pendingVoicePreview.url);
  }
  state.pendingVoicePreview = null;
  if (els.voicePreviewAudio) {
    els.voicePreviewAudio.removeAttribute("src");
    els.voicePreviewAudio.load?.();
  }
  if (els.voicePreviewMeta) {
    els.voicePreviewMeta.textContent = "00:00";
  }
  if (els.voicePreviewBar) {
    els.voicePreviewBar.style.display = "none";
  }
}

async function flushPendingIceCandidates() {
  if (!state.peerConnection || !state.peerConnection.remoteDescription || !state.pendingIceCandidates.length) {
    return;
  }
  const pending = [...state.pendingIceCandidates];
  state.pendingIceCandidates = [];
  for (const candidate of pending) {
    try {
      await CallMedia.addIceCandidate(state.peerConnection, candidate);
    } catch (_) {}
  }
  logCallEvent("ICE candidates applied");
}

function showVoicePreview(file, durationSeconds) {
  clearVoicePreview();
  const objectUrl = URL.createObjectURL(file);
  state.pendingVoicePreview = { file, durationSeconds, url: objectUrl };
  if (els.voicePreviewAudio) {
    els.voicePreviewAudio.src = objectUrl;
  }
  if (els.voicePreviewMeta) {
    els.voicePreviewMeta.textContent = formatDuration(durationSeconds);
  }
  if (els.voicePreviewBar) {
    els.voicePreviewBar.style.display = "flex";
  }
}

function resetVoiceRecordingUi() {
  els.voiceBtn.textContent = "Voice";
  els.voiceBtn.classList.remove("recording");
}

async function loadIceConfig() {
  try {
    const body = await api("/config/ice");
    const servers = Array.isArray(body.iceServers) ? body.iceServers : [];
    if (servers.length) {
      rtcConfig = { iceServers: servers };
      return;
    }
  } catch (_) {}
  rtcConfig = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };
}

function beep(freq = 620, ms = 90) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const oscillator = ctx.createOscillator();
    const gainNode = ctx.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = freq;
    gainNode.gain.value = 0.035;
    oscillator.connect(gainNode);
    gainNode.connect(ctx.destination);
    oscillator.start();
    setTimeout(() => {
      oscillator.stop();
      ctx.close();
    }, ms);
  } catch (_) {}
}

async function parseJsonSafe(response) {
  try {
    return await response.json();
  } catch (_) {
    return {};
  }
}

async function api(path, options = {}) {
  const response = await fetch(path, options);
  const body = await parseJsonSafe(response);
  if (!response.ok) {
    let errMsg = `Request failed (${response.status})`;
    if (body.detail) {
      if (Array.isArray(body.detail)) {
        errMsg = body.detail.map(err => {
          const field = err.loc ? err.loc[err.loc.length - 1] : "";
          return field ? `${field}: ${err.msg}` : err.msg;
        }).join("; ");
      } else if (typeof body.detail === "string") {
        errMsg = body.detail;
      } else {
        errMsg = JSON.stringify(body.detail);
      }
    } else if (body.message) {
      errMsg = body.message;
    }
    throw new Error(errMsg);
  }
  return body;
}

function wsUrl(path) {
  const protocol = location.protocol === "https:" ? "wss" : "ws";
  return `${protocol}://${location.host}${path}?username=${encodeURIComponent(state.username)}&token=${encodeURIComponent(state.token)}`;
}

function applyTheme(theme) {
  document.body.classList.toggle("light", theme === "light");
  els.themeBtn.textContent = theme === "light" ? "🌞" : "🌙";
}

function restoreTheme() {
  applyTheme(localStorage.getItem(LS_THEME) || "dark");
}

function toggleTheme() {
  const next = document.body.classList.contains("light") ? "dark" : "light";
  localStorage.setItem(LS_THEME, next);
  applyTheme(next);
}

function saveAuth() {
  localStorage.setItem(LS_USER, state.username);
  localStorage.setItem(LS_TOKEN, state.token);
}

function clearAuth() {
  localStorage.removeItem(LS_USER);
  localStorage.removeItem(LS_TOKEN);
}

function resetChatState() {
  state.usersByUsername.clear();
  state.currentUserId = null;
  state.conversations = [];
  state.selectedConversationId = null;
  state.selectedMessageId = null;
  state.messagesByConversation.clear();
  state.incomingTypingMap.clear();
  els.chatList.innerHTML = "";
  els.messages.innerHTML = "";
  els.typingIndicator.textContent = "";
  renderHeader();
}

function selectedConversation() {
  return state.conversations.find((chat) => Number(chat.id) === Number(state.selectedConversationId)) || null;
}

function selectedPeerForCall() {
  const chat = selectedConversation();
  if (!chat || chat.type !== "direct") return "";
  const peer = (chat.participants || []).find((item) => item.username !== state.username);
  return peer?.username || "";
}

function renderProfile() {
  els.profileName.textContent = state.username || "Not logged in";
  const connected = state.ws && state.ws.readyState === WebSocket.OPEN;
  els.profileState.textContent = connected ? "Connected" : "Disconnected";
}

function formatTimestamp(value) {
  if (!value) return "";
  try {
    return new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch (_) {
    return "";
  }
}

function renderHeader() {
  const chat = selectedConversation();
  if (!chat) {
    els.chatTitle.textContent = "Select a chat";
    els.chatPresence.textContent = "No conversation selected";
    return;
  }
  els.chatTitle.textContent = chat.display_name || "Chat";
  if (chat.type === "direct") {
    const peer = (chat.participants || []).find((item) => item.username !== state.username);
    if (!peer) {
      els.chatPresence.textContent = "Private chat";
      return;
    }
    const online = Number(peer.is_online) === 1;
    els.chatPresence.textContent = online ? "Online" : `Last seen: ${peer.last_seen_at || "unknown"}`;
    return;
  }
  const members = (chat.participants || []).length;
  els.chatPresence.textContent = `${members} members`;
}

function renderConversations() {
  const term = els.chatSearchInput.value.trim().toLowerCase();
  const filtered = state.conversations.filter((item) => {
    if (!term) return true;
    return String(item.display_name || "").toLowerCase().includes(term) || String(item.last_message || "").toLowerCase().includes(term);
  });

  els.chatList.innerHTML = "";
  if (!filtered.length) {
    els.chatList.innerHTML = "<small class='small'>No chats found.</small>";
    return;
  }

  filtered.forEach((chat) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = `chat-item ${Number(chat.id) === Number(state.selectedConversationId) ? "active" : ""}`.trim();
    const unread = Number(chat.unread_count || 0);
    const subtitle = chat.last_message || "No messages yet";

    card.innerHTML = `
      <div class="chat-row">
        <strong>${chat.display_name || "Chat"}</strong>
        ${unread > 0 ? `<span class="badge">${unread}</span>` : `<small class="small">${formatTimestamp(chat.last_message_at || chat.updated_at)}</small>`}
      </div>
      <div class="chat-sub">${subtitle}</div>
    `;

    card.addEventListener("click", async () => {
      state.selectedConversationId = Number(chat.id);
      state.selectedMessageId = null;
      renderConversations();
      renderHeader();
      await loadConversationMessages(Number(chat.id));
      if (window.innerWidth <= 900) {
        els.sidebar.classList.remove("show-mobile");
      }
    });
    els.chatList.appendChild(card);
  });
}

function escapeHtml(rawText) {
  const div = document.createElement("div");
  div.textContent = String(rawText || "");
  return div.innerHTML;
}

function renderMessageBody(message) {
  if (message.message_type === "image" && message.media_path) {
    return `<img src="${message.media_path}" alt="image" />`;
  }
  if (message.message_type === "voice" && message.media_path) {
    return `<audio controls playsinline webkit-playsinline src="${message.media_path}"></audio>`;
  }
  if (message.message_type === "file" && message.media_path) {
    return `<a href="${message.media_path}" target="_blank" rel="noreferrer">${escapeHtml(message.content || "Download file")}</a>`;
  }
  return escapeHtml(message.content || "").replace(/\n/g, "<br>");
}

function renderTypingState() {
  const chatId = Number(state.selectedConversationId || 0);
  if (!chatId) {
    els.typingIndicator.textContent = "";
    return;
  }
  const usernames = Array.from(state.incomingTypingMap.values());
  els.typingIndicator.textContent = usernames.length ? `${usernames.join(", ")} typing...` : "";
}

function renderMessages() {
  const chatId = Number(state.selectedConversationId || 0);
  const items = state.messagesByConversation.get(chatId) || [];
  const fragment = document.createDocumentFragment();

  if (!items.length) {
    els.messages.innerHTML = "<small class='small'>No messages yet. Say hello 👋</small>";
    return;
  }

  items.forEach((message) => {
    if (message.message_type === "system") {
      const wrapper = document.createElement("div");
      wrapper.style.display = "flex";
      wrapper.style.justifyContent = "center";
      wrapper.style.width = "100%";
      wrapper.style.margin = "6px 0";

      const systemDiv = document.createElement("div");
      systemDiv.className = "system-message-bubble";
      systemDiv.style.background = "var(--panel-2)";
      systemDiv.style.color = "var(--muted)";
      systemDiv.style.fontSize = "12px";
      systemDiv.style.padding = "5px 12px";
      systemDiv.style.borderRadius = "8px";
      systemDiv.style.border = "1px solid var(--border)";
      systemDiv.style.textAlign = "center";
      systemDiv.style.boxShadow = "var(--shadow)";
      systemDiv.textContent = message.content;

      wrapper.appendChild(systemDiv);
      fragment.appendChild(wrapper);
      return;
    }

    const mine = Number(message.sender_id) === Number(state.currentUserId);
    const wrapper = document.createElement("div");
    wrapper.className = `msg-wrap ${mine ? "me" : ""}`.trim();

    const bubble = document.createElement("button");
    bubble.type = "button";
    bubble.className = `msg ${mine ? "me" : ""} ${Number(message.id) === Number(state.selectedMessageId) ? "selected" : ""}`.trim();
    bubble.innerHTML = `
      <span class="msg-select-badge">✓</span>
      <div>${renderMessageBody(message)}</div>
      <div class="msg-meta">
        <span>${mine ? "You" : escapeHtml(message.sender_username || "User")} • ${formatTimestamp(message.created_at)}</span>
        <span>${message.edited_at ? "(edited) " : ""}${escapeHtml(message.receipt || "")}</span>
      </div>
    `;
    bubble.addEventListener("click", () => {
      state.selectedMessageId = Number(message.id);
      renderMessages();
      logSystem(`Selected message #${message.id}`);
    });
    bubble.addEventListener("dblclick", () => {
      state.selectedMessageId = Number(message.id);
      renderMessages();
      if (mine) {
        els.optDeleteEveryoneBtn.style.display = "block";
      } else {
        els.optDeleteEveryoneBtn.style.display = "none";
      }
      if (message.message_type === "text" || message.message_type === "emoji") {
        els.optCopyBtn.style.display = "block";
      } else {
        els.optCopyBtn.style.display = "none";
      }
      els.msgOptionsModal.classList.add("show");
    });
    wrapper.appendChild(bubble);
    fragment.appendChild(wrapper);
  });

  els.messages.innerHTML = "";
  els.messages.appendChild(fragment);
  els.messages.scrollTop = els.messages.scrollHeight;
}

async function refreshUsers() {
  const body = await api(`/users?username=${encodeURIComponent(state.username)}&token=${encodeURIComponent(state.token)}`);
  state.usersByUsername.clear();
  (body.items || []).forEach((user) => {
    state.usersByUsername.set(user.username, user);
    if (user.username === state.username) state.currentUserId = Number(user.id);
  });
}

async function refreshConversations() {
  if (!state.username || !state.token) return;
  const search = els.chatSearchInput.value.trim();
  const body = await api(`/conversations?username=${encodeURIComponent(state.username)}&token=${encodeURIComponent(state.token)}&search=${encodeURIComponent(search)}`);
  state.conversations = Array.isArray(body.items) ? body.items : [];
  renderConversations();
  renderHeader();
}

function scheduleRefreshConversations(delay = 300) {
  clearTimeout(refreshConversationsTimer);
  refreshConversationsTimer = setTimeout(() => {
    refreshConversationsTimer = null;
    void refreshConversations();
  }, delay);
}

async function loadConversationMessages(conversationId) {
  if (!conversationId) return;
  const body = await api(`/conversations/${conversationId}/messages?username=${encodeURIComponent(state.username)}&token=${encodeURIComponent(state.token)}`);
  const items = Array.isArray(body.items) ? body.items : [];
  state.messagesByConversation.set(Number(conversationId), items);
  renderMessages();

  const hasPeerMessages = items.some((item) => Number(item.sender_id) !== Number(state.currentUserId));
  if (hasPeerMessages) {
    sendChatEvent({ action: "mark_conversation_read", conversation_id: Number(conversationId) });
  }
}

function sendChatEvent(payload) {
  if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return;
  state.ws.send(JSON.stringify(payload));
}

function sendSignal(type, target, data = {}) {
  if (!state.signalWs || state.signalWs.readyState !== WebSocket.OPEN) return;
  state.signalWs.send(JSON.stringify({ type, target, data }));
}
function clearReconnectTimer(channel) {
  if (channel === "chat" && state.chatReconnectTimer) {
    clearTimeout(state.chatReconnectTimer);
    state.chatReconnectTimer = null;
    return;
  }
  if (channel === "signal" && state.signalReconnectTimer) {
    clearTimeout(state.signalReconnectTimer);
    state.signalReconnectTimer = null;
  }
}

function scheduleReconnect(channel) {
  if (!state.username || !state.token) return;
  if (channel === "chat") {
    if (state.chatReconnectTimer) return;
    state.chatReconnectTimer = setTimeout(() => {
      state.chatReconnectTimer = null;
      connectChatSocket();
    }, state.chatReconnectDelay);
    state.chatReconnectDelay = Math.min(state.chatReconnectDelay * 1.5, state.reconnectMaxDelay);
    return;
  }
  if (state.signalReconnectTimer) return;
  state.signalReconnectTimer = setTimeout(() => {
    state.signalReconnectTimer = null;
    connectSignalSocket();
  }, state.signalReconnectDelay);
  state.signalReconnectDelay = Math.min(state.signalReconnectDelay * 1.5, state.reconnectMaxDelay);
}

async function handleChatSocketMessage(rawPayload) {
  const payload = rawPayload || {};
  const type = payload.type;
  const data = payload.data || {};

  if (type === "presence") {
    if (Array.isArray(data.items)) {
      data.items.forEach((user) => {
        state.usersByUsername.set(user.username, user);
        if (user.username === state.username) state.currentUserId = Number(user.id);
      });
    } else if (data.username) {
      const existing = state.usersByUsername.get(data.username) || { username: data.username };
      existing.is_online = data.is_online;
      if (data.last_seen_at) existing.last_seen_at = data.last_seen_at;
      state.usersByUsername.set(data.username, existing);
      state.conversations = state.conversations.map((chat) => ({
        ...chat,
        participants: (chat.participants || []).map((participant) =>
          participant.username === data.username
            ? {
                ...participant,
                is_online: data.is_online,
                last_seen_at: data.last_seen_at || participant.last_seen_at,
              }
            : participant
        ),
      }));
    }
    renderHeader();
    renderConversations();
    renderProfile();
    return;
  }

  if (type === "typing") {
    const chatId = Number(data.conversation_id || 0);
    if (!chatId || chatId !== Number(state.selectedConversationId)) return;
    if (data.is_typing) {
      state.incomingTypingMap.set(String(data.username), String(data.username));
    } else {
      state.incomingTypingMap.delete(String(data.username));
    }
    renderTypingState();
    return;
  }

  if (type === "conversation_refresh") {
    await refreshConversations();
    const conversationId = Number(data.conversation_id || 0);
    if (conversationId && conversationId === Number(state.selectedConversationId)) {
      await loadConversationMessages(conversationId);
    }
    return;
  }

  if (type === "message_new") {
    const item = data;
    const chatId = Number(item.conversation_id);
    const list = state.messagesByConversation.get(chatId) || [];
    list.push(item);
    state.messagesByConversation.set(chatId, list);
    if (chatId === Number(state.selectedConversationId)) {
      renderMessages();
      if (item.sender_username !== state.username) beep(650, 80);
    } else {
      beep(690, 90);
    }
    scheduleRefreshConversations();
    return;
  }

  if (type === "message_update") {
    const item = data;
    const chatId = Number(item.conversation_id);
    const list = state.messagesByConversation.get(chatId) || [];
    const index = list.findIndex((row) => Number(row.id) === Number(item.id));
    if (index >= 0) {
      list[index] = { ...list[index], ...item };
      state.messagesByConversation.set(chatId, list);
    }
    if (chatId === Number(state.selectedConversationId)) renderMessages();
    scheduleRefreshConversations();
    return;
  }

  if (type === "message_delete") {
    const chatId = Number(data.conversation_id || 0);
    const list = state.messagesByConversation.get(chatId) || [];
    const filtered = list.filter((item) => Number(item.id) !== Number(data.message_id));
    state.messagesByConversation.set(chatId, filtered);
    if (chatId === Number(state.selectedConversationId)) renderMessages();
    scheduleRefreshConversations();
    return;
  }

  if (type === "receipt_update") {
    const chatId = Number(data.conversation_id || 0);
    const messageId = Number(data.message_id || 0);
    const list = state.messagesByConversation.get(chatId) || [];
    if (data.status === "read" && messageId > 0) {
      list.forEach((item) => {
        if (Number(item.id) <= messageId && Number(item.sender_id) === Number(state.currentUserId)) {
          item.receipt = "✓✓ Read";
        }
      });
      state.messagesByConversation.set(chatId, list);
    }
    if (chatId === Number(state.selectedConversationId)) renderMessages();
    scheduleRefreshConversations();
    return;
  }

  if (type === "moderation") {
    logSystem(data.message || "Message removed by moderation policy.");
    beep(400, 120);
    return;
  }

  if (type === "error") {
    logSystem(data.message || "Socket error");
  }
}

function registerChatSocket(socket) {
  socket.onopen = async () => {
    clearReconnectTimer("chat");
    state.chatReconnectDelay = 1200;
    renderProfile();
    logSystem("Chat connected.");
    await refreshConversations();
    if (state.selectedConversationId) {
      await loadConversationMessages(Number(state.selectedConversationId));
    }
  };

  socket.onmessage = async (event) => {
    try {
      const payload = JSON.parse(event.data);
      await handleChatSocketMessage(payload);
    } catch (_) {}
  };

  socket.onclose = () => {
    renderProfile();
    logSystem("Chat disconnected. Reconnecting...");
    scheduleReconnect("chat");
  };
}

const AudioSounds = {
  ctx: null,
  activeSource: null,
  ringInterval: null,

  init() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
  },

  playRingtoneOutgoing() {
    this.init();
    this.stop();
    logSystem("Playing outgoing ringtone...");
    const playRing = () => {
      if (this.ctx.state === "suspended") this.ctx.resume();
      
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      
      osc1.frequency.value = 440;
      osc2.frequency.value = 480;
      gain.gain.setValueAtTime(0, this.ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.04, this.ctx.currentTime + 0.1);
      gain.gain.setValueAtTime(0.04, this.ctx.currentTime + 2.0);
      gain.gain.linearRampToValueAtTime(0, this.ctx.currentTime + 2.1);
      
      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(this.ctx.destination);
      
      osc1.start();
      osc2.start();
      
      osc1.stop(this.ctx.currentTime + 2.1);
      osc2.stop(this.ctx.currentTime + 2.1);
      
      this.activeSource = { stop: () => {
        try { osc1.stop(); osc2.stop(); } catch(e){}
      }};
    };
    
    playRing();
    this.ringInterval = setInterval(playRing, 5000);
  },

  playRingtoneIncoming() {
    this.init();
    this.stop();
    logSystem("Playing incoming ringtone...");
    const playRing = () => {
      if (this.ctx.state === "suspended") this.ctx.resume();
      
      const now = this.ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.50]; // C5, E5, G5, C6
      const duration = 0.2;
      
      notes.forEach((freq, idx) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + idx * 0.25);
        
        gain.gain.setValueAtTime(0, now + idx * 0.25);
        gain.gain.linearRampToValueAtTime(0.04, now + idx * 0.25 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.25 + duration);
        
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        
        osc.start(now + idx * 0.25);
        osc.stop(now + idx * 0.25 + duration);
      });
    };

    playRing();
    this.ringInterval = setInterval(playRing, 2500);
  },

  playDisconnect() {
    this.init();
    this.stop();
    if (this.ctx.state === "suspended") this.ctx.resume();
    
    const now = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.frequency.setValueAtTime(350, now + i * 0.15);
      gain.gain.setValueAtTime(0.04, now + i * 0.15);
      gain.gain.setValueAtTime(0.04, now + i * 0.15 + 0.08);
      gain.gain.linearRampToValueAtTime(0, now + i * 0.15 + 0.1);
      
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + i * 0.15);
      osc.stop(now + i * 0.15 + 0.1);
    }
  },

  stop() {
    if (this.ringInterval) {
      clearInterval(this.ringInterval);
      this.ringInterval = null;
    }
    if (this.activeSource) {
      try { this.activeSource.stop(); } catch(e){}
      this.activeSource = null;
    }
  }
};

function setCallPanelActive(active, isDanger = false) {
  if (!els.callPanel) return;
  els.callPanel.classList.toggle("active-call", active && !isDanger);
  els.callPanel.classList.toggle("active-call-danger", active && isDanger);
}

function stopCallTimer() {
  if (state.callTimerHandle) clearInterval(state.callTimerHandle);
  state.callTimerHandle = null;
  state.callStartedAt = null;
  els.callTimer.textContent = "00:00";
}

function startCallTimer() {
  stopCallTimer();
  state.callStartedAt = Date.now();
  state.callTimerHandle = setInterval(() => {
    if (!state.callStartedAt) return;
    const elapsed = Math.floor((Date.now() - state.callStartedAt) / 1000);
    const mm = String(Math.floor(elapsed / 60)).padStart(2, "0");
    const ss = String(elapsed % 60).padStart(2, "0");
    els.callTimer.textContent = `${mm}:${ss}`;
  }, 1000);
}

function updateControlButtonsUI() {
  if (state.micMuted) {
    els.btnToggleMic.textContent = "🔇";
    els.btnToggleMic.classList.add("active");
  } else {
    els.btnToggleMic.textContent = "🎙️";
    els.btnToggleMic.classList.remove("active");
  }

  if (state.callType === "video") {
    els.btnToggleVideo.style.display = "flex";
    if (state.cameraOff) {
      els.btnToggleVideo.textContent = "🚫";
      els.btnToggleVideo.classList.add("active");
    } else {
      els.btnToggleVideo.textContent = "📷";
      els.btnToggleVideo.classList.remove("active");
    }
    els.btnToggleFullscreen.style.display = "flex";
  } else {
    els.btnToggleVideo.style.display = "none";
    els.btnToggleFullscreen.style.display = "none";
  }

  if (state.speakerMuted) {
    els.btnToggleSpeaker.textContent = "🔇";
    els.btnToggleSpeaker.classList.add("active");
  } else {
    els.btnToggleSpeaker.textContent = "🔊";
    els.btnToggleSpeaker.classList.remove("active");
  }
}

function clearNetworkRetry() {
  if (state.networkRetryTimer) {
    clearTimeout(state.networkRetryTimer);
    state.networkRetryTimer = null;
  }
  state.networkRetryAttempts = 0;
}

async function retryIceConnection(reason) {
  if (!state.peerConnection || state.networkRetryAttempts >= 3) {
    logSystem(`Call ended after network retries (${reason}).`);
    endCall(false);
    return;
  }
  state.networkRetryAttempts += 1;
  logCallState("network-retry", { attempt: state.networkRetryAttempts, reason });
  try {
    state.peerConnection.restartIce();
    if (state.callTarget && state.peerConnection.localDescription) {
      const offer = await state.peerConnection.createOffer({ iceRestart: true });
      await state.peerConnection.setLocalDescription(offer);
      sendSignal("offer", state.callTarget, {
        sdp: offer.sdp,
        type: offer.type,
        callType: state.callType,
        iceRestart: true,
      });
    }
  } catch (error) {
    logCallState("network-retry-failed", { message: String(error?.message || error) });
    endCall(false);
  }
}

function scheduleNetworkRetry(reason, delayMs = 2500) {
  clearTimeout(state.networkRetryTimer);
  state.networkRetryTimer = setTimeout(() => {
    state.networkRetryTimer = null;
    void retryIceConnection(reason);
  }, delayMs);
}

function setupCallUi(callType, targetUsername) {
  if (callType === "video") {
    CallMedia.prepareVideoElement(els.localVideo, { muted: true });
    els.localVideo.srcObject = state.localStream;
    els.localVideo.style.display = "block";
    els.localVideo.style.opacity = "1";
    els.voiceCallUi.style.display = "none";
    els.videoGrid.style.display = "block";
    els.callPanel.classList.remove("voice-active");
    els.callPanel.classList.add("video-active");
    void CallMedia.playMediaElement(els.localVideo, "local video");
  } else {
    els.localVideo.srcObject = null;
    els.localVideo.style.display = "none";
    els.voiceCallUi.style.display = "flex";
    els.videoGrid.style.display = "none";
    els.callPanel.classList.remove("video-active");
    els.callPanel.classList.add("voice-active");
    els.voiceCallAvatar.textContent = targetUsername.substring(0, 2).toUpperCase();
  }
}

async function createPeerConnection(targetUsername, callType) {
  state.callTarget = targetUsername;
  state.callType = callType;
  state.iceRestartAttempts = 0;
  clearNetworkRetry();

  state.micMuted = false;
  state.cameraOff = false;
  state.speakerMuted = false;
  updateControlButtonsUI();

  if (state.peerConnection) {
    try { state.peerConnection.close(); } catch (_) {}
  }
  state.remoteStream = null;

  state.peerConnection = CallMedia.createPeerConnection(rtcConfig);

  state.peerConnection.onicecandidate = (event) => {
    if (event.candidate) {
      logCallEvent("ICE candidate generated");
      sendSignal("ice-candidate", targetUsername, { candidate: event.candidate });
    }
  };

  state.peerConnection.ontrack = (event) => {
    const remoteStream = CallMedia.streamFromTrackEvent(event);
    state.remoteStream = remoteStream;
    CallMedia.attachRemoteStream(remoteStream, {
      callType,
      remoteVideo: els.remoteVideo,
      remoteAudio: els.remoteAudio,
    });
    logCallEvent("Remote stream attached");
  };

  state.peerConnection.onconnectionstatechange = () => {
    const connState = state.peerConnection?.connectionState;
    logCallState("connection", { state: connState });

    if (connState === "connected") {
      clearTimeout(state.connectionLostTimeout);
      state.connectionLostTimeout = null;
      clearNetworkRetry();
      els.callState.textContent = `Connected with ${targetUsername}`;
      AudioSounds.stop();
      startCallTimer();
      if (state.remoteStream) {
        CallMedia.attachRemoteStream(state.remoteStream, {
          callType: state.callType,
          remoteVideo: els.remoteVideo,
          remoteAudio: els.remoteAudio,
        });
      }
      logCallEvent("Call connected");
    } else if (connState === "disconnected") {
      clearTimeout(state.connectionLostTimeout);
      state.connectionLostTimeout = setTimeout(() => {
        if (state.peerConnection?.connectionState === "disconnected") {
          scheduleNetworkRetry("disconnected", 3000);
        }
      }, 8000);
    } else if (connState === "failed") {
      scheduleNetworkRetry("connection-failed", 1500);
    } else if (connState === "closed") {
      logCallState("closed");
    }
  };

  state.peerConnection.oniceconnectionstatechange = () => {
    const iceState = state.peerConnection?.iceConnectionState;
    logCallState("ice", { state: iceState });
    if (iceState === "connected" || iceState === "completed") {
      clearNetworkRetry();
    } else if (iceState === "disconnected") {
      scheduleNetworkRetry("ice-disconnected", 4000);
    } else if (iceState === "failed") {
      if (state.iceRestartAttempts < 2) {
        state.iceRestartAttempts += 1;
        logSystem("Reconnecting call (ICE)...");
        void retryIceConnection("ice-failed");
      } else {
        scheduleNetworkRetry("ice-failed", 2000);
      }
    }
  };

  const stream = await CallMedia.requestUserMedia(callType);
  state.localStream = stream;
  setupCallUi(callType, targetUsername);

  stream.getTracks().forEach((track) => {
    state.peerConnection.addTrack(track, stream);
  });
  logCallState("local-media-ready", {
    audio: stream.getAudioTracks().length,
    video: stream.getVideoTracks().length,
  });
}

async function endCall(notifyPeer = true) {
  logCallEvent("Call ended");
  clearTimeout(state.missedCallTimeout);
  clearTimeout(state.connectionLostTimeout);
  clearNetworkRetry();
  state.missedCallTimeout = null;
  state.connectionLostTimeout = null;
  state.callOfferSentAt = null;

  AudioSounds.stop();
  
  let duration = 0;
  if (state.callStartedAt) {
    duration = Math.floor((Date.now() - state.callStartedAt) / 1000);
  }

  if (notifyPeer && state.callTarget) {
    sendSignal("end-call", state.callTarget, { duration: duration, callType: state.callType });
  }

  if (state.callTarget || state.pendingCallFrom) {
    AudioSounds.playDisconnect();
  }

  if (state.peerConnection) {
    try { state.peerConnection.close(); } catch(e){}
    state.peerConnection = null;
  }

  if (state.localStream) {
    state.localStream.getTracks().forEach((track) => track.stop());
    state.localStream = null;
  }

  state.callTarget = "";
  state.pendingCallFrom = "";
  state.pendingOffer = null;
  state.pendingIceCandidates = [];
  state.iceRestartAttempts = 0;
  state.remoteStream = null;

  els.localVideo.srcObject = null;
  els.remoteVideo.srcObject = null;
  els.remoteAudio.srcObject = null;
  els.callState.textContent = "No active call";
  els.incomingCallModal.classList.remove("show");
  
  stopCallTimer();
  setCallPanelActive(false);
  
  if (els.callPanel) {
    els.callPanel.classList.add("minimized");
    els.callPanel.classList.remove("voice-active");
    els.callPanel.classList.remove("video-active");
  }
  
  if (state.currentTab === "calls") {
    loadCallHistory();
  }
}

async function handleSignalMessage(rawPayload) {
  const payload = rawPayload || {};
  const type = String(payload.type || "").trim();
  const from = String(payload.from || "").trim();
  const data = payload.data || {};

  if (type === "offer") {
    const isIceRestart = Boolean(data.iceRestart);
    if (!isIceRestart && (state.peerConnection || els.incomingCallModal.classList.contains("show"))) {
      sendSignal("call-busy", from, { callType: data.callType || "voice" });
      return;
    }
    if (!data?.sdp || !data?.type) {
      logSystem("Received invalid call offer.");
      return;
    }

    if (isIceRestart && state.peerConnection && (state.callTarget === from || state.pendingCallFrom === from)) {
      try {
        await CallMedia.setRemoteDescription(state.peerConnection, { type: data.type, sdp: data.sdp });
        const answer = await CallMedia.createAnswer(state.peerConnection);
        sendSignal("answer", from, answer);
        await flushPendingIceCandidates();
        logCallEvent("ICE restart answer sent");
      } catch (error) {
        logCallState("ice-restart-offer-failed", { message: String(error?.message || error) });
      }
      return;
    }

    state.pendingCallFrom = from;
    state.pendingOffer = { type: data.type, sdp: data.sdp, callType: data.callType || "voice" };
    state.callType = data.callType || "voice";
    state.pendingIceCandidates = [];
    logCallEvent("Incoming offer received");

    AudioSounds.playRingtoneIncoming();

    els.incomingCallTitle.textContent = `Incoming ${state.callType} call`;
    els.incomingCallText.textContent = `${from} is calling you...`;
    
    const initials = from.substring(0, 2).toUpperCase();
    els.incomingCallAvatar.textContent = initials;
    
    els.incomingCallModal.classList.add("show");
    els.callState.textContent = `Incoming call from ${from}`;
    setCallPanelActive(true, true);
    
    sendSignal("ringing", from, { callType: state.callType });
    return;
  }

  if (type === "ringing") {
    if (state.peerConnection && state.callTarget === from) {
      els.callState.textContent = `Ringing...`;
    }
    return;
  }

  if (type === "call-busy") {
    logSystem(`${from} is busy.`);
    AudioSounds.stop();
    els.callState.textContent = `User is busy`;
    AudioSounds.playDisconnect();
    setTimeout(() => {
      endCall(false);
    }, 3000);
    return;
  }

  if (type === "answer") {
    if (!state.peerConnection) return;
    if (!data?.sdp || !data?.type) return;
    await CallMedia.setRemoteDescription(state.peerConnection, { type: data.type, sdp: data.sdp });
    logCallEvent("Answer received");
    clearTimeout(state.missedCallTimeout);
    state.missedCallTimeout = null;
    state.callOfferSentAt = null;
    AudioSounds.stop();
    setCallPanelActive(true, false);
    await flushPendingIceCandidates();
    return;
  }

  if (type === "ice-candidate") {
    if (data?.candidate) {
      logCallEvent("ICE candidate received");
      if (state.peerConnection && state.peerConnection.remoteDescription) {
        try {
          await CallMedia.addIceCandidate(state.peerConnection, data.candidate);
        } catch (_) {}
      } else {
        state.pendingIceCandidates.push(data.candidate);
      }
    }
    return;
  }

  if (type === "call-declined") {
    logSystem(`${from} declined your call.`);
    AudioSounds.stop();
    await endCall(false);
    return;
  }

  if (type === "call-missed") {
    logSystem(`Missed call from ${from}.`);
    AudioSounds.stop();
    await endCall(false);
    return;
  }

  if (type === "end-call") {
    logSystem(`Call ended by ${from}.`);
    AudioSounds.stop();
    await endCall(false);
  }
}

function registerSignalSocket(socket) {
  socket.onopen = () => {
    clearReconnectTimer("signal");
    state.signalReconnectDelay = 1200;
    logSystem("Signaling connected.");
  };
  socket.onmessage = async (event) => {
    try {
      const payload = JSON.parse(event.data);
      await handleSignalMessage(payload);
    } catch (_) {}
  };
  socket.onclose = () => {
    logSystem("Signaling disconnected. Reconnecting...");
    scheduleReconnect("signal");
  };
}

function toggleMic() {
  if (!state.localStream) return;
  const audioTrack = state.localStream.getAudioTracks()[0];
  if (audioTrack) {
    state.micMuted = !state.micMuted;
    audioTrack.enabled = !state.micMuted;
    updateControlButtonsUI();
    logCallEvent(state.micMuted ? "Microphone muted" : "Microphone unmuted");
  }
}

function toggleVideo() {
  if (state.callType !== "video" || !state.localStream) return;
  const videoTrack = state.localStream.getVideoTracks()[0];
  if (videoTrack) {
    state.cameraOff = !state.cameraOff;
    videoTrack.enabled = !state.cameraOff;
    if (state.cameraOff) {
      els.localVideo.style.opacity = "0";
    } else {
      els.localVideo.style.opacity = "1";
    }
    updateControlButtonsUI();
    logCallEvent(state.cameraOff ? "Camera off" : "Camera on");
  }
}

async function toggleSpeaker() {
  state.speakerMuted = !state.speakerMuted;
  els.remoteAudio.muted = state.speakerMuted;
  if (els.remoteVideo) els.remoteVideo.muted = state.speakerMuted;
  if (!state.speakerMuted) {
    await CallMedia.unlockAudio();
    await CallMedia.playMediaElement(els.remoteAudio, "remote audio");
    if (state.callType === "video") {
      await CallMedia.playMediaElement(els.remoteVideo, "remote video");
    }
    if (CallMedia.isAndroid) {
      await CallMedia.setSpeakerRoute(els.remoteAudio, true);
    }
  }
  updateControlButtonsUI();
  logCallEvent(state.speakerMuted ? "Speaker muted" : "Speaker enabled");
}

function toggleFullscreen() {
  if (state.callType !== "video") return;
  if (!document.fullscreenElement) {
    els.callPanel.requestFullscreen().catch(() => {});
  } else {
    document.exitFullscreen().catch(() => {});
  }
}

function switchTab(tab) {
  state.currentTab = tab;
  if (tab === "chats") {
    els.tabChatsBtn.style.background = "var(--accent)";
    els.tabChatsBtn.style.color = "#fff";
    els.tabChatsBtn.classList.remove("secondary");
    
    els.tabCallsBtn.style.background = "transparent";
    els.tabCallsBtn.style.color = "var(--muted)";
    els.tabCallsBtn.classList.add("secondary");
    
    els.chatActionsSection.style.display = "flex";
    els.chatList.style.display = "grid";
    els.callList.style.display = "none";
    refreshConversations();
  } else {
    els.tabCallsBtn.style.background = "var(--accent)";
    els.tabCallsBtn.style.color = "#fff";
    els.tabCallsBtn.classList.remove("secondary");
    
    els.tabChatsBtn.style.background = "transparent";
    els.tabChatsBtn.style.color = "var(--muted)";
    els.tabChatsBtn.classList.add("secondary");
    
    els.chatActionsSection.style.display = "none";
    els.chatList.style.display = "none";
    els.callList.style.display = "grid";
    loadCallHistory();
  }
}

async function loadCallHistory() {
  if (!state.username || !state.token) return;
  try {
    const body = await api(`/calls?username=${encodeURIComponent(state.username)}&token=${encodeURIComponent(state.token)}`);
    renderCallHistory(body.items || []);
  } catch (error) {
    logSystem(`Failed to load call history: ${error.message}`);
  }
}

function renderCallHistory(items) {
  els.callList.innerHTML = "";
  if (!items.length) {
    els.callList.innerHTML = "<small class='small' style='padding: 10px;'>No call history yet.</small>";
    return;
  }

  items.forEach((call) => {
    const card = document.createElement("div");
    card.className = "chat-item";
    card.style.cursor = "default";
    card.style.display = "flex";
    card.style.justifyContent = "space-between";
    card.style.alignItems = "center";
    card.style.gap = "8px";

    const timeStr = new Date(call.started_at).toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });

    const isMissed = call.status === "missed" || call.status === "rejected";
    const arrow = call.is_caller ? "↗" : "↙";
    const arrowColor = isMissed ? "var(--danger)" : "var(--accent)";
    const callIcon = call.call_type === "video" ? "📹" : "📞";

    const detailText = `${callIcon} ${capitalizeWord(call.status)} call`;

    const infoDiv = document.createElement("div");
    infoDiv.style.flex = "1";
    infoDiv.innerHTML = `
      <div class="chat-row" style="margin-bottom: 4px;">
        <strong>${call.partner_username}</strong>
        <small class="small">${timeStr}</small>
      </div>
      <div class="chat-sub" style="display:flex; align-items:center; gap:4px;">
        <span style="color: ${arrowColor}; font-weight: bold; font-size: 14px;">${arrow}</span>
        <span>${detailText}</span>
      </div>
    `;

    const actionBtn = document.createElement("button");
    actionBtn.type = "button";
    actionBtn.className = "secondary";
    actionBtn.style.padding = "6px 10px";
    actionBtn.style.borderRadius = "50%";
    actionBtn.textContent = callIcon;
    actionBtn.title = `Call ${call.partner_username} back`;
    actionBtn.addEventListener("click", () => {
      els.chatSearchInput.value = "";
      els.chatSearchInput.dispatchEvent(new Event("input"));
      
      api("/conversations/direct", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: state.username,
          token: state.token,
          target_username: call.partner_username,
        }),
      }).then((body) => {
        state.selectedConversationId = Number(body.item.id);
        refreshConversations().then(() => {
          loadConversationMessages(Number(body.item.id)).then(() => {
            switchTab("chats");
            startCall(call.call_type);
          });
        });
      }).catch((e) => {
        logSystem(`Callback failed: ${e.message}`);
      });
    });

    card.appendChild(infoDiv);
    card.appendChild(actionBtn);
    els.callList.appendChild(card);
  });
}

function connectChatSocket() {
  if (!state.username || !state.token) return;
  if (state.ws && (state.ws.readyState === WebSocket.OPEN || state.ws.readyState === WebSocket.CONNECTING)) return;
  state.ws = new WebSocket(wsUrl("/ws"));
  registerChatSocket(state.ws);
}

function connectSignalSocket() {
  if (!state.username || !state.token) return;
  if (state.signalWs && (state.signalWs.readyState === WebSocket.OPEN || state.signalWs.readyState === WebSocket.CONNECTING)) return;
  state.signalWs = new WebSocket(wsUrl("/ws/signaling"));
  registerSignalSocket(state.signalWs);
}

function connectSockets() {
  if (!state.username || !state.token) return;
  connectChatSocket();
  connectSignalSocket();
}

function sendTypingSignal(isTyping) {
  const chatId = Number(state.selectedConversationId || 0);
  if (!chatId) return;
  sendChatEvent({ action: "typing", conversation_id: chatId, is_typing: Boolean(isTyping) });
}

function sendMessage() {
  const chatId = Number(state.selectedConversationId || 0);
  const content = els.messageInput.value.trim();
  if (!chatId || !content) return;
  sendChatEvent({ action: "send_message", conversation_id: chatId, content, message_type: "text" });
  els.messageInput.value = "";
  sendTypingSignal(false);
}

async function uploadSelectedFile(file) {
  return uploadSelectedFileWithMeta(file, {});
}

async function uploadSelectedFileWithMeta(file, { durationSeconds = 0, isVoice = false } = {}) {
  if (!file) return;
  const chatId = Number(state.selectedConversationId || 0);
  if (!chatId) {
    logSystem("Please select a chat first.");
    return;
  }
  const form = new FormData();
  form.append("file", file);
  form.append("conversation_id", String(chatId));
  form.append("username", state.username);
  form.append("token", state.token);
  if (isVoice) {
    form.append("duration_seconds", String(Math.max(0, Math.floor(durationSeconds))));
  }
  try {
    await api("/messages/upload", { method: "POST", body: form });
    els.fileInput.value = "";
    if (isVoice) {
      logVoiceEvent("Upload successful");
    } else {
      logSystem("Media sent.");
    }
  } catch (error) {
    const message = String(error?.message || "Upload failed");
    if (isVoice) {
      logVoiceEvent(`Upload failed: ${message}`);
    }
    if (message.toLowerCase().includes("failed to fetch")) {
      logSystem("Upload failed: network or CORS error. Please verify backend is reachable.");
    } else {
      logSystem(`Upload failed: ${message}`);
    }
  }
}

async function toggleVoiceRecording() {
  if (!window.MediaRecorder || !navigator.mediaDevices?.getUserMedia) {
    logSystem("Voice messages are not supported in this browser.");
    return;
  }
  const chatId = Number(state.selectedConversationId || 0);
  if (!chatId) {
    logSystem("Please select a chat before recording voice.");
    return;
  }
  if (state.mediaRecorder && state.mediaRecorder.state === "recording") {
    logVoiceEvent("Recording stopped");
    try {
      state.mediaRecorder.requestData();
    } catch (_) {}
    state.mediaRecorder.stop();
    resetVoiceRecordingUi();
    return;
  }
  try {
    clearVoicePreview();
    await CallMedia.unlockAudio();
    await CallMedia.queryPermission("audio");
    const stream = await CallMedia.requestAudioOnlyMedia();
    state.recordingStream = stream;
    state.recordingStartedAt = Date.now();
    const { recorder, mimeType } = CallMedia.createRecorder(stream);
    state.mediaRecorder = recorder;
    state.recordingChunks = [];

    state.mediaRecorder.ondataavailable = (event) => {
      if (event.data?.size) state.recordingChunks.push(event.data);
    };
    state.mediaRecorder.onstop = () => {
      state.recordingStream?.getTracks().forEach((track) => track.stop());
      state.recordingStream = null;
      const mime = mimeType || "audio/webm";
      const extension = CallMedia.extensionForMime(mime);
      const blob = new Blob(state.recordingChunks, { type: mime });
      const durationSeconds = Math.max(1, Math.floor((Date.now() - Number(state.recordingStartedAt || Date.now())) / 1000));
      if (!blob.size) {
        logVoiceEvent("Upload failed: empty recording");
        resetVoiceRecordingUi();
        return;
      }
      const file = new File([blob], `voice-${Date.now()}.${extension}`, { type: mime });
      showVoicePreview(file, durationSeconds);
      resetVoiceRecordingUi();
      logVoiceEvent(`Recording ready (${durationSeconds}s)`);
    };
    state.mediaRecorder.onerror = (event) => {
      logSystem("Voice recording failed.");
      logVoiceEvent(`Upload failed: recorder error (${event?.error?.name || "unknown"})`);
      resetVoiceRecordingUi();
      state.recordingStream?.getTracks().forEach((track) => track.stop());
      state.recordingStream = null;
    };
    // Timeslice ensures mobile browsers emit data during recording.
    state.mediaRecorder.start(250);
    logVoiceEvent("Recording started");
    els.voiceBtn.textContent = "Stop";
    els.voiceBtn.classList.add("recording");
  } catch (error) {
    const message = String(error?.message || "Permission dismissed");
    logSystem(`Voice recording blocked: ${message}`);
    logVoiceEvent(`Recording blocked: ${message}`);
    resetVoiceRecordingUi();
  }
}

function editSelectedMessage() {
  if (!state.selectedConversationId || !state.selectedMessageId) {
    logSystem("Select a message to edit.");
    return;
  }
  const content = window.prompt("Edit message:");
  if (!content?.trim()) return;
  sendChatEvent({
    action: "edit_message",
    conversation_id: Number(state.selectedConversationId),
    message_id: Number(state.selectedMessageId),
    content: content.trim(),
  });
}

function deleteSelectedMessage(mode) {
  if (!state.selectedConversationId || !state.selectedMessageId) {
    logSystem("Select a message to delete.");
    return;
  }
  sendChatEvent({
    action: "delete_message",
    conversation_id: Number(state.selectedConversationId),
    message_id: Number(state.selectedMessageId),
    mode,
  });
}

async function searchMessagesInChat() {
  const chatId = Number(state.selectedConversationId || 0);
  if (!chatId) {
    logSystem("Open a chat before searching.");
    return;
  }
  const keyword = window.prompt("Search keyword:");
  if (!keyword?.trim()) return;
  const body = await api(`/conversations/${chatId}/search?keyword=${encodeURIComponent(keyword.trim())}&username=${encodeURIComponent(state.username)}&token=${encodeURIComponent(state.token)}`);
  logSystem(`Found ${(body.items || []).length} messages for "${keyword.trim()}".`);
}

async function createDirectChat() {
  const target = window.prompt("Enter username for private chat:");
  if (!target?.trim()) return;
  await api("/conversations/direct", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: state.username,
      token: state.token,
      target_username: target.trim(),
    }),
  });
  await refreshConversations();
}

async function createGroupChat() {
  const title = window.prompt("Group name:");
  if (!title?.trim()) return;
  const membersRaw = window.prompt("Members (comma separated usernames):", "");
  const members = String(membersRaw || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

  await api("/conversations/group", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: state.username,
      token: state.token,
      title: title.trim(),
      members,
    }),
  });
  await refreshConversations();
}

async function startCall(callType) {
  const target = selectedPeerForCall();
  if (!target) {
    logSystem("Calling is available only in direct conversations.");
    return;
  }
  if (state.peerConnection) {
    logSystem("You already have an active call.");
    return;
  }

  logCallEvent("Call started");
  state.callType = callType;
  
  els.callPanelTitle.textContent = `${callType === "video" ? "📹 Video" : "📞 Voice"} Call: ${target}`;
  
  try {
    if (!state.signalWs || state.signalWs.readyState !== WebSocket.OPEN) {
      logSystem("Signaling not connected. Reconnecting...");
      connectSignalSocket();
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
    await CallMedia.unlockAudio();
    await createPeerConnection(target, callType);
    AudioSounds.playRingtoneOutgoing();

    const offer = await CallMedia.createOffer(state.peerConnection);
    logCallEvent("Offer created");
    
    sendSignal("offer", target, { 
      sdp: offer.sdp, 
      type: offer.type, 
      callType: callType 
    });
    
    state.callOfferSentAt = Date.now();
    els.callState.textContent = `Calling ${target}...`;
    if (els.callPanel) els.callPanel.classList.remove("minimized");
    setCallPanelActive(true, false);

    clearTimeout(state.missedCallTimeout);
    state.missedCallTimeout = setTimeout(async () => {
      if (state.peerConnection && state.callOfferSentAt) {
        sendSignal("call-missed", target, { callType: callType });
        logSystem(`Missed call to ${target}.`);
        await endCall(false);
      }
    }, 30000);
  } catch (error) {
    logSystem(`Call failed to start: ${error.message}`);
    logCallState("start-failed", { message: error.message });
    await endCall(false);
  }
}

async function acceptIncomingCall() {
  const from = state.pendingCallFrom;
  const offer = state.pendingOffer;
  if (!from || !offer) return;
  
  els.incomingCallModal.classList.remove("show");
  AudioSounds.stop();
  logCallEvent("Call accepted");

  els.callPanelTitle.textContent = `${state.callType === "video" ? "📹 Video" : "📞 Voice"} Call: ${from}`;

  try {
    await CallMedia.unlockAudio();
    await createPeerConnection(from, state.callType);
    await CallMedia.setRemoteDescription(state.peerConnection, { type: offer.type, sdp: offer.sdp });

    const answer = await CallMedia.createAnswer(state.peerConnection);
    logCallEvent("Answer created");
    
    sendSignal("answer", from, answer);
    els.callState.textContent = `Call with ${from}`;
    state.pendingCallFrom = "";
    state.pendingOffer = null;
    
    if (els.callPanel) els.callPanel.classList.remove("minimized");
    setCallPanelActive(true, false);

    await flushPendingIceCandidates();
  } catch (error) {
    logSystem(`Failed to accept call: ${error.message}`);
    await endCall(true);
  }
}

async function rejectIncomingCall() {
  const from = state.pendingCallFrom;
  if (!from) return;
  AudioSounds.stop();
  sendSignal("call-declined", from, { callType: state.callType });
  
  state.pendingCallFrom = "";
  state.pendingOffer = null;
  state.pendingIceCandidates = [];
  
  els.incomingCallModal.classList.remove("show");
  els.callState.textContent = "No active call";
  setCallPanelActive(false);
}

async function signup() {
  const username = els.usernameInput.value.trim();
  const password = els.passwordInput.value;
  if (!username || !password) return;
  try {
    const body = await api("/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    els.authStatus.textContent = body.message || "Signup successful.";
  } catch (error) {
    els.authStatus.textContent = `Signup failed: ${error.message}`;
  }
}

async function login() {
  const username = els.usernameInput.value.trim();
  const password = els.passwordInput.value;
  if (!username || !password) return;
  try {
    const body = await api("/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    if (!body.success || !body.token) {
      throw new Error(body.message || "Login failed.");
    }
    state.username = username;
    state.token = body.token;
    saveAuth();
    await CallMedia.unlockAudio();
    els.authOverlay.style.display = "none";
    renderProfile();
    await refreshUsers();
    await refreshConversations();
    await loadIceConfig();
    if (typeof CallMedia !== "undefined") {
      logSystem(`Device: ${JSON.stringify(CallMedia.deviceInfo())}`);
    }
    connectSockets();
  } catch (error) {
    els.authStatus.textContent = `Login failed: ${error.message}`;
  }
}

async function logout() {
  await endCall(false);
  if (state.ws) state.ws.close();
  if (state.signalWs) state.signalWs.close();
  state.ws = null;
  state.signalWs = null;
  clearReconnectTimer("chat");
  clearReconnectTimer("signal");
  clearAuth();
  state.username = "";
  state.token = "";
  resetChatState();
  els.authOverlay.style.display = "grid";
  renderProfile();
}

function tryRestoreSession() {
  const username = localStorage.getItem(LS_USER) || "";
  const token = localStorage.getItem(LS_TOKEN) || "";
  if (!username || !token) return;
  state.username = username;
  state.token = token;
  els.authOverlay.style.display = "none";
  renderProfile();
  refreshUsers()
    .then(refreshConversations)
    .then(loadIceConfig)
    .then(connectSockets)
    .catch(async () => {
      await logout();
      logSystem("Session expired. Please login again.");
    });
}

els.signupBtn.addEventListener("click", () => void signup());
els.loginBtn.addEventListener("click", () => void login());
els.logoutBtn.addEventListener("click", () => void logout());
els.themeBtn.addEventListener("click", toggleTheme);
els.chatSearchInput.addEventListener("input", () => scheduleRefreshConversations(200));
els.newDirectBtn.addEventListener("click", () => void createDirectChat());
els.newGroupBtn.addEventListener("click", () => void createGroupChat());
els.sendBtn.addEventListener("click", sendMessage);
els.emojiBtn.addEventListener("click", () => {
  els.messageInput.value += "😊";
  els.messageInput.focus();
});
els.uploadBtn.addEventListener("click", () => {
  els.fileInput.click();
});
els.fileInput.addEventListener("change", () => {
  if (els.fileInput.files?.[0]) {
    void uploadSelectedFile(els.fileInput.files[0]);
  }
});
els.voiceBtn.addEventListener("click", () => void toggleVoiceRecording());
els.voicePreviewSendBtn.addEventListener("click", async () => {
  if (!state.pendingVoicePreview?.file) return;
  const pending = { ...state.pendingVoicePreview };
  await uploadSelectedFileWithMeta(pending.file, {
    durationSeconds: pending.durationSeconds,
    isVoice: true,
  });
  clearVoicePreview();
});
els.voicePreviewDeleteBtn.addEventListener("click", () => {
  clearVoicePreview();
  logVoiceEvent("Preview deleted before send");
});
els.editMsgBtn.addEventListener("click", editSelectedMessage);
els.deleteForMeBtn.addEventListener("click", () => deleteSelectedMessage("me"));
els.deleteForEveryoneBtn.addEventListener("click", () => deleteSelectedMessage("everyone"));
els.searchInChatBtn.addEventListener("click", () => void searchMessagesInChat());
els.toggleSidebarBtn.addEventListener("click", () => {
  els.sidebar.classList.toggle("show-mobile");
});
els.closeSidebarBtn.addEventListener("click", () => {
  els.sidebar.classList.remove("show-mobile");
});
els.voiceCallBtn.addEventListener("click", () => void startCall("voice"));
els.videoCallBtn.addEventListener("click", () => void startCall("video"));
els.acceptCallBtn.addEventListener("click", () => void acceptIncomingCall());
els.rejectCallBtn.addEventListener("click", () => void rejectIncomingCall());
els.endCallBtn.addEventListener("click", () => void endCall(true));

// Add listeners for calling control buttons and sidebar tabs
els.tabChatsBtn.addEventListener("click", () => switchTab("chats"));
els.tabCallsBtn.addEventListener("click", () => switchTab("calls"));
els.btnToggleMic.addEventListener("click", toggleMic);
els.btnToggleVideo.addEventListener("click", toggleVideo);
els.btnToggleSpeaker.addEventListener("click", toggleSpeaker);
els.btnToggleFullscreen.addEventListener("click", toggleFullscreen);

els.closeMsgOptionsBtn.addEventListener("click", () => {
  els.msgOptionsModal.classList.remove("show");
});
els.optCopyBtn.addEventListener("click", () => {
  const chatId = Number(state.selectedConversationId || 0);
  const list = state.messagesByConversation.get(chatId) || [];
  const message = list.find((item) => Number(item.id) === Number(state.selectedMessageId));
  if (message && message.content) {
    navigator.clipboard.writeText(message.content)
      .then(() => logSystem("Copied message to clipboard."))
      .catch(() => logSystem("Failed to copy message."));
  }
  els.msgOptionsModal.classList.remove("show");
});
els.optDeleteMeBtn.addEventListener("click", () => {
  deleteSelectedMessage("me");
  els.msgOptionsModal.classList.remove("show");
});
els.optDeleteEveryoneBtn.addEventListener("click", () => {
  deleteSelectedMessage("everyone");
  els.msgOptionsModal.classList.remove("show");
});
els.msgOptionsModal.addEventListener("click", (event) => {
  if (event.target === els.msgOptionsModal) {
    els.msgOptionsModal.classList.remove("show");
  }
});

if (els.callPanel) {
  els.callPanel.addEventListener("click", () => {
    if (els.callPanel.classList.contains("minimized")) {
      els.callPanel.classList.remove("minimized");
    }
  });
}

if (els.toggleCallPanelBtn) {
  els.toggleCallPanelBtn.addEventListener("click", (event) => {
    event.stopPropagation(); // Avoid triggering the parent panel's expand click
    if (els.callPanel) {
      els.callPanel.classList.add("minimized");
    }
  });
}

els.messageInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendMessage();
    return;
  }
  sendTypingSignal(true);
  clearTimeout(state.typingTimer);
  state.typingTimer = setTimeout(() => sendTypingSignal(false), 1000);
});

window.addEventListener("beforeunload", () => {
  if (state.ws) state.ws.close();
  if (state.signalWs) state.signalWs.close();
});

restoreTheme();
tryRestoreSession();
