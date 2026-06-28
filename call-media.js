/**
 * Mobile-safe media, permissions, and WebRTC helpers for Pulse Chat.
 */
const CallMedia = (() => {
  const isIOS =
    /iPad|iPhone|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(navigator.userAgent);
  const isMobile = isIOS || isAndroid;

  let audioUnlockCtx = null;
  let onLog = null;

  function setLogger(fn) {
    onLog = typeof fn === "function" ? fn : null;
  }

  function log(category, message, detail = null) {
    const line = detail ? `${message} | ${JSON.stringify(detail)}` : message;
    console.info(`[CallMedia:${category}]`, line);
    if (onLog) onLog(category, line);
  }

  function deviceInfo() {
    return { isIOS, isAndroid, isMobile, secureContext: window.isSecureContext };
  }

  async function unlockAudio() {
    log("audio", "Unlocking audio session");
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        if (!audioUnlockCtx) audioUnlockCtx = new Ctx();
        if (audioUnlockCtx.state === "suspended") await audioUnlockCtx.resume();
        log("audio", "AudioContext state", { state: audioUnlockCtx.state });
      }
    } catch (error) {
      log("audio", "AudioContext unlock failed", { error: String(error?.message || error) });
    }
  }

  async function queryPermission(kind) {
    if (!navigator.permissions?.query) {
      log("permission", `Permissions API unavailable for ${kind}`);
      return "unknown";
    }
    try {
      const name = kind === "video" ? "camera" : "microphone";
      const status = await navigator.permissions.query({ name });
      log("permission", `${name} permission`, { state: status.state });
      return status.state;
    } catch (error) {
      log("permission", `Permission query failed for ${kind}`, { error: String(error?.message || error) });
      return "unknown";
    }
  }

  function mediaErrorMessage(error) {
    const name = error?.name || "";
    if (name === "NotAllowedError" || name === "PermissionDeniedError") {
      return isIOS
        ? "Microphone/camera access denied. Open Settings → Safari → Microphone/Camera and allow access for this site."
        : "Microphone/camera access denied. Allow permissions in your browser site settings.";
    }
    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      return "No microphone or camera was found on this device.";
    }
    if (name === "NotReadableError" || name === "TrackStartError") {
      return "Microphone or camera is in use by another app. Close other apps and try again.";
    }
    if (name === "SecurityError") {
      return "Media requires HTTPS. Open the app via https:// or http://127.0.0.1 on this device.";
    }
    if (name === "OverconstrainedError") {
      return "This device does not support the requested camera/microphone settings.";
    }
    return String(error?.message || "Could not access microphone or camera.");
  }

  function showPermissionDialog(kind, message) {
    return new Promise((resolve) => {
      const modal = document.getElementById("permissionModal");
      const title = document.getElementById("permissionModalTitle");
      const body = document.getElementById("permissionModalBody");
      const retryBtn = document.getElementById("permissionRetryBtn");
      const cancelBtn = document.getElementById("permissionCancelBtn");
      if (!modal || !title || !body || !retryBtn || !cancelBtn) {
        window.alert(message);
        resolve(false);
        return;
      }
      title.textContent = kind === "video" ? "Camera & Microphone Required" : "Microphone Required";
      body.textContent = message;
      modal.classList.add("show");

      const cleanup = () => {
        modal.classList.remove("show");
        retryBtn.removeEventListener("click", onRetry);
        cancelBtn.removeEventListener("click", onCancel);
      };
      const onRetry = () => {
        cleanup();
        resolve(true);
      };
      const onCancel = () => {
        cleanup();
        resolve(false);
      };
      retryBtn.addEventListener("click", onRetry);
      cancelBtn.addEventListener("click", onCancel);
    });
  }

  function buildConstraints(callType) {
    const audio = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };
    if (callType !== "video") {
      return { audio, video: false };
    }
    return {
      audio,
      video: {
        facingMode: { ideal: "user" },
        width: { ideal: 640, max: 1280 },
        height: { ideal: 480, max: 720 },
        frameRate: { ideal: 24, max: 30 },
      },
    };
  }

  async function requestUserMedia(callType, { retryOnDeny = true } = {}) {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("This browser does not support microphone/camera access.");
    }
    if (!window.isSecureContext) {
      throw new Error("Microphone and camera require a secure connection (HTTPS or localhost).");
    }

    await unlockAudio();
    const constraints = buildConstraints(callType);
    log("permission", "Requesting getUserMedia", { callType, constraints, ...deviceInfo() });

    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      log("permission", "getUserMedia granted", {
        audioTracks: stream.getAudioTracks().length,
        videoTracks: stream.getVideoTracks().length,
      });
      return stream;
    } catch (error) {
      log("permission", "getUserMedia denied", { name: error?.name, message: error?.message });
      const friendly = mediaErrorMessage(error);
      if (retryOnDeny) {
        const retry = await showPermissionDialog(callType === "video" ? "video" : "audio", friendly);
        if (retry) {
          return requestUserMedia(callType, { retryOnDeny: false });
        }
      }
      throw new Error(friendly);
    }
  }

  async function requestAudioOnlyMedia({ retryOnDeny = true } = {}) {
    return requestUserMedia("voice", { retryOnDeny });
  }

  function pickRecorderMimeType() {
    const candidates = isIOS
      ? ["audio/mp4", "audio/aac", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"]
      : ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4", "audio/aac"];
    const selected = candidates.find((type) => window.MediaRecorder?.isTypeSupported?.(type)) || "";
    log("audio", "Selected recorder mime", { selected: selected || "default", isIOS, isAndroid });
    return selected;
  }

  function extensionForMime(mime) {
    const value = String(mime || "").toLowerCase();
    if (value.includes("mp4") || value.includes("aac")) return "m4a";
    if (value.includes("ogg")) return "ogg";
    return "webm";
  }

  function createRecorder(stream) {
    const mimeType = pickRecorderMimeType();
    const options = mimeType ? { mimeType } : undefined;
    try {
      return { recorder: new MediaRecorder(stream, options), mimeType: mimeType || "audio/webm" };
    } catch (_) {
      return { recorder: new MediaRecorder(stream), mimeType: mimeType || "audio/webm" };
    }
  }

  function prepareVideoElement(videoEl, { muted = false } = {}) {
    if (!videoEl) return;
    videoEl.setAttribute("playsinline", "");
    videoEl.setAttribute("webkit-playsinline", "");
    videoEl.playsInline = true;
    videoEl.muted = muted;
    videoEl.autoplay = true;
  }

  function prepareAudioElement(audioEl) {
    if (!audioEl) return;
    audioEl.setAttribute("playsinline", "");
    audioEl.setAttribute("webkit-playsinline", "");
    audioEl.autoplay = true;
  }

  async function playMediaElement(element, label) {
    if (!element) return false;
    prepareAudioElement(element);
    prepareVideoElement(element, { muted: element.muted });
    try {
      await element.play();
      log("audio", `${label} playback started`);
      return true;
    } catch (error) {
      log("audio", `${label} playback blocked`, { error: String(error?.message || error) });
      return false;
    }
  }

  function streamFromTrackEvent(event) {
    if (event.streams && event.streams[0]) return event.streams[0];
    return new MediaStream([event.track]);
  }

  function attachRemoteStream(remoteStream, { callType, remoteVideo, remoteAudio }) {
    log("webrtc", "Attaching remote stream", {
      callType,
      tracks: remoteStream.getTracks().map((t) => ({ kind: t.kind, enabled: t.enabled })),
    });
    if (callType === "video" && remoteVideo) {
      prepareVideoElement(remoteVideo);
      remoteVideo.srcObject = remoteStream;
      void playMediaElement(remoteVideo, "remote video");
    }
    if (remoteAudio) {
      prepareAudioElement(remoteAudio);
      remoteAudio.srcObject = remoteStream;
      void playMediaElement(remoteAudio, "remote audio");
    }
  }

  function buildRtcConfig(baseConfig) {
    const config = { ...(baseConfig || { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] }) };
    if (isMobile) {
      config.iceCandidatePoolSize = 4;
      config.bundlePolicy = "max-bundle";
    }
    log("webrtc", "RTC config", config);
    return config;
  }

  function createPeerConnection(baseConfig) {
    const pc = new RTCPeerConnection(buildRtcConfig(baseConfig));
    log("webrtc", "PeerConnection created");
    return pc;
  }

  async function createOffer(pc) {
    const offer = await pc.createOffer({
      offerToReceiveAudio: true,
      offerToReceiveVideo: true,
      iceRestart: false,
    });
    await pc.setLocalDescription(offer);
    log("webrtc", "Local offer set");
    return offer;
  }

  async function createAnswer(pc) {
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    log("webrtc", "Local answer set");
    return answer;
  }

  async function setRemoteDescription(pc, description) {
    await pc.setRemoteDescription(new RTCSessionDescription(description));
    log("webrtc", "Remote description set", { type: description?.type });
  }

  async function addIceCandidate(pc, candidate) {
    await pc.addIceCandidate(new RTCIceCandidate(candidate));
  }

  async function setSpeakerRoute(audioEl, useSpeaker) {
    if (!audioEl) return false;
    if (typeof audioEl.setSinkId !== "function") {
      log("audio", "setSinkId not supported on this device");
      audioEl.muted = !useSpeaker;
      return false;
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const outputs = devices.filter((d) => d.kind === "audiooutput");
      const speaker = outputs.find((d) => /speaker|default/i.test(d.label)) || outputs[0];
      if (speaker?.deviceId) {
        await audioEl.setSinkId(speaker.deviceId);
        log("audio", "Speaker route updated", { deviceId: speaker.deviceId, useSpeaker });
        return true;
      }
    } catch (error) {
      log("audio", "Speaker route failed", { error: String(error?.message || error) });
    }
    return false;
  }

  return {
    setLogger,
    log,
    deviceInfo,
    unlockAudio,
    queryPermission,
    mediaErrorMessage,
    showPermissionDialog,
    requestUserMedia,
    requestAudioOnlyMedia,
    pickRecorderMimeType,
    extensionForMime,
    createRecorder,
    prepareVideoElement,
    prepareAudioElement,
    playMediaElement,
    streamFromTrackEvent,
    attachRemoteStream,
    buildRtcConfig,
    createPeerConnection,
    createOffer,
    createAnswer,
    setRemoteDescription,
    addIceCandidate,
    setSpeakerRoute,
    isIOS,
    isAndroid,
    isMobile,
  };
})();
