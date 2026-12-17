// Dartboard Camera Controller (?screen=camera)
// Single-pass luma motion detection, WAIT_FOR_CLEAR board clearing, sparse slots, and dataset upload
window.App = window.App || {};

// Pure helpers (unit-tested in test_camera_logic.js)
App.mergeCameraSlots = function(localThumbs, localOnly, serverThumbs, resolveUri) {
  const resolve = resolveUri || (u => u);
  for (let i = 0; i < 3; i++) {
    const srv = Array.isArray(serverThumbs) ? serverThumbs[i] : null;
    if (srv) {
      localThumbs[i] = resolve(srv);
      localOnly[i] = false;
    } else if (!(localOnly[i] && localThumbs[i])) {
      localThumbs[i] = null;
      localOnly[i] = false;
    }
  }
  return localThumbs;
};

App.purgeFallbackQueue = function(queue, visitKey, dartIndex) {
  if (!Array.isArray(queue) || !visitKey) return 0;
  let removed = 0;
  for (let i = queue.length - 1; i >= 0; i--) {
    const item = queue[i];
    if (item && item.visitKey === visitKey && (dartIndex == null || item.dartIndex === dartIndex)) {
      queue.splice(i, 1);
      removed++;
    }
  }
  return removed;
};

App.initCamera = function() {
  const mainApp = document.getElementById("main-app-container");
  const spectatorScreen = document.getElementById("spectator-screen");
  const remoteScreen = document.getElementById("remote-screen");
  const cameraScreen = document.getElementById("camera-screen");

  if (mainApp) mainApp.style.display = "none";
  if (spectatorScreen) spectatorScreen.style.display = "none";
  if (remoteScreen) remoteScreen.style.display = "none";
  if (cameraScreen) cameraScreen.style.display = "flex";

  const initialBoardId = App.getUrlBoardId ? App.getUrlBoardId() : null;
  const sync = new SyncHub(false, { mode: "board", boardId: initialBoardId });
  App.sync = sync;

  // Active match/visit state (stays disarmed until first GAME_STATE arrives)
  let matchActive = false;
  let wasFinished = false;
  let currentMatchId = "";
  let currentLegIndex = 1;
  let currentVisitNumber = 1;
  let activeVisitKey = "";
  let previousVisitKey = "";
  let boardClient = null;
  const getActiveBoardId = () => (boardClient ? boardClient.getBoardId() : (initialBoardId || "1"));

  // Detection parameters (2 user knobs + tested constants)
  let sensitivity = parseFloat(localStorage.getItem("cam_v2_move_sens")) || 0.0008;
  let circleSizePx = parseInt(localStorage.getItem("cam_v2_circle_px"), 10) || 240;
  const PIXEL_DIFF_THRESHOLD = 20;
  const RETRIEVAL_CUTOFF = 0.14;
  const SETTLE_DELAY_MS = 180;
  const CAPTURE_COOLDOWN_MS = 280;
  const MAX_FALLBACK_QUEUE = 9;

  // Visit & board-clear state
  const capturedThumbs = [null, null, null];
  const localOnlySlots = [false, false, false];
  let visitDisarmed = false;
  let waitingForClear = false;
  let hasDartsInBoard = false;
  let lastCaptureTime = 0;

  // Lightweight capped in-memory retry queue for short LAN Wi-Fi drops
  const fallbackQueue = [];
  let isFlushingFallbacks = false;

  // Motion state machine: "IDLE" | "IN_MOTION" | "SETTLING"
  let detectState = "IDLE";
  let motionStartTime = 0;
  let settleStartTime = 0;
  let peakMotion = 0;
  let isRetrievalEvent = false;

  // DOM elements
  const video = document.getElementById("cam-video");
  const motionMeter = document.getElementById("cam-motion-meter-fill");
  const motionText = document.getElementById("cam-motion-meter-text");
  const circleText = document.getElementById("cam-circle-meter-text");
  const retLabel = document.getElementById("cam-ret-label");
  const guideEl = document.querySelector(".cam-overlay-guide");
  if (guideEl && circleSizePx) {
    guideEl.style.width = `${circleSizePx}px`;
    guideEl.style.height = `${circleSizePx}px`;
  }
  if (retLabel) retLabel.textContent = String(Math.round(RETRIEVAL_CUTOFF * 100));
  const statusBadge = document.getElementById("cam-status-badge");
  const visitKeyBadge = document.getElementById("cam-visit-key-badge");
  const fallbackNotice = document.getElementById("cam-fallback-notice");
  const debugBar = document.getElementById("cam-debug-bar");

  // Offscreen analysis canvas (160x120) and full-res snapshot canvas
  const procW = 160;
  const procH = 120;
  const procCanvas = document.createElement("canvas");
  procCanvas.width = procW;
  procCanvas.height = procH;
  const procCtx = procCanvas.getContext("2d", { willReadFrequently: true });

  const snapCanvas = document.createElement("canvas");
  const snapCtx = snapCanvas.getContext("2d");

  const previewCanvas = document.createElement("canvas");
  const previewCtx = previewCanvas.getContext("2d");
  let previewTimer = null;
  let previewInFlight = false;

  // Luma frame references: { gray: Uint8Array, mean: number }
  let prevFrame = null;
  let refFrame = null;
  let emptyBoardRef = null;
  let preClearRef = null;
  const idleFrameHistory = [];
  let animFrameId = null;

  function getCapturedCount() {
    let n = 0;
    for (let i = 0; i < 3; i++) if (capturedThumbs[i]) n++;
    return n;
  }

  function getNextFreeSlot() {
    for (let i = 0; i < 3; i++) if (!capturedThumbs[i]) return i + 1;
    return 0;
  }

  function resolveThumbUri(uri) {
    if (!uri) return null;
    if (uri.startsWith("/")) {
      const base = (sync && sync.serverBase) || "";
      return `${base}${uri}`;
    }
    return uri;
  }

  function updateStatus(text, type = "normal") {
    if (!statusBadge) return;
    if (cameraError && type !== "error") return;
    statusBadge.textContent = text;
    statusBadge.className = `cam-badge cam-badge-${type}`;
  }

  function updateVisitDisplay() {
    if (visitKeyBadge) {
      visitKeyBadge.textContent = matchActive
        ? `${activeVisitKey} (${getCapturedCount()}/3)`
        : "No Active Match";
    }
  }

  function renderThumbnails() {
    const nextSlot = getNextFreeSlot();
    const armed = matchActive && !visitDisarmed && !waitingForClear;
    for (let i = 1; i <= 3; i++) {
      const slot = document.getElementById(`cam-slot-${i}`);
      const img = document.getElementById(`cam-thumb-${i}`);
      const btnDel = document.getElementById(`cam-del-${i}`);
      const uri = capturedThumbs[i - 1];

      if (slot) {
        if (armed && i === nextSlot) slot.classList.add("next-target");
        else slot.classList.remove("next-target");
      }
      if (img) {
        if (uri) {
          img.src = uri;
          img.style.display = "block";
          if (btnDel) btnDel.style.display = "block";
        } else {
          img.src = "";
          img.style.display = "none";
          if (btnDel) btnDel.style.display = "none";
        }
      }
    }
    updateVisitDisplay();
  }

  let visitGen = 0;
  const inFlightUploads = {};
  let startCameraSeq = 0;

  function abortSlotUpload(slot) {
    const ctrl = inFlightUploads[slot];
    if (ctrl) {
      delete inFlightUploads[slot];
      try { ctrl.abort(); } catch (e) {}
    }
  }

  function resetVisit(keepStatus = false) {
    visitGen++;
    Object.keys(inFlightUploads).forEach(abortSlotUpload);
    capturedThumbs[0] = null;
    capturedThumbs[1] = null;
    capturedThumbs[2] = null;
    localOnlySlots[0] = false;
    localOnlySlots[1] = false;
    localOnlySlots[2] = false;
    visitDisarmed = false;
    waitingForClear = false;
    hasDartsInBoard = false;
    preClearRef = null;
    detectState = "IDLE";
    isRetrievalEvent = false;
    peakMotion = 0;
    idleFrameHistory.length = 0;
    if (prevFrame) {
      refFrame = prevFrame;
      emptyBoardRef = prevFrame;
      idleFrameHistory.push(prevFrame);
    }
    renderThumbnails();
    if (!keepStatus) {
      updateStatus(matchActive ? "🟢 Armed (Dart 1/3)" : "⏳ Waiting for active match...", matchActive ? "ready" : "waiting");
    }
  }

  function enterWaitForClear() {
    capturedThumbs[0] = null;
    capturedThumbs[1] = null;
    capturedThumbs[2] = null;
    localOnlySlots[0] = false;
    localOnlySlots[1] = false;
    localOnlySlots[2] = false;
    visitDisarmed = false;
    waitingForClear = true;
    preClearRef = prevFrame || refFrame;
    detectState = "IDLE";
    isRetrievalEvent = false;
    peakMotion = 0;
    idleFrameHistory.length = 0;
    renderThumbnails();
    updateStatus("🖐️ Pull Darts to Arm Next Visit", "retrieval");
  }

  async function syncStagedFromServer(visitKey) {
    if (!visitKey) return;
    const base = (sync && sync.serverBase) || "";
    try {
      const res = await fetch(`${base}/api/camera/state?visitKey=${encodeURIComponent(visitKey)}&board=${encodeURIComponent(getActiveBoardId())}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data.visitKey !== activeVisitKey || !Array.isArray(data.thumbs)) return;
      App.mergeCameraSlots(capturedThumbs, localOnlySlots, data.thumbs, resolveThumbUri);
      const count = getCapturedCount();
      if (count > 0) {
        hasDartsInBoard = true;
        waitingForClear = false;
        visitDisarmed = count >= 3;
      }
      renderThumbnails();
      if (count >= 3) updateStatus("🎯 3/3 Staged — Enter Score & Pull Darts", "ready");
      else if (count > 0) updateStatus(`🟢 Armed (Dart ${getNextFreeSlot()}/3) — ${count} Staged`, "ready");
    } catch (e) {}
  }

  // Camera initialization with fallbacks and lens switcher (mobile Safari/Chrome safe)
  let activeStream = null;
  let cameraError = "";
  let videoDevices = [];
  let activeDeviceIdx = -1;

  function updateDebugBar(note = "") {
    if (!debugBar) return;
    const track = activeStream && activeStream.getVideoTracks()[0];
    const tState = track ? `${track.readyState}${track.muted ? "/muted" : ""}` : "none";
    const tLabel = track && track.label ? track.label.slice(0, 22) : "";
    const vw = video ? video.videoWidth : 0;
    const vh = video ? video.videoHeight : 0;
    const rs = video ? video.readyState : 0;
    const paused = video ? video.paused : true;
    const sse = sync && sync.eventSource ? sync.eventSource.readyState : -1;
    debugBar.textContent = `${location.protocol}//:${location.port} | ${vw}x${vh} rs=${rs} ${paused ? "PAUSED" : "PLAY"} trk=${tState} sse=${sse} ${tLabel} ${note}`.trim();
  }

  async function startCamera(deviceId = null) {
    const mySeq = ++startCameraSeq;
    cameraError = "";
    updateStatus("Connecting camera...", "waiting");
    updateDebugBar("starting");

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const hint = location.protocol !== "https:" && location.hostname !== "localhost"
        ? " — Use HTTPS Camera URL"
        : "";
      cameraError = `❌ Camera API Unavailable${hint}`;
      updateStatus(cameraError, "error");
      updateDebugBar("no mediaDevices");
      return;
    }

    if (activeStream) {
      activeStream.getTracks().forEach(t => t.stop());
      activeStream = null;
    }

    const constraints = deviceId
      ? [{ video: { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }, { video: { deviceId: { exact: deviceId } }, audio: false }]
      : [
          { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
          { video: { facingMode: { ideal: "environment" } }, audio: false },
          { video: true, audio: false }
        ];

    let stream = null;
    let lastErr = null;
    for (const c of constraints) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(c);
        if (stream) break;
      } catch (e) {
        lastErr = e;
      }
    }

    if (!stream) {
      if (mySeq !== startCameraSeq) return;
      const reason = lastErr && lastErr.name ? ` (${lastErr.name})` : "";
      cameraError = `❌ Camera Blocked/Unavailable${reason}`;
      updateStatus(cameraError, "error");
      updateDebugBar(lastErr ? `${lastErr.name}: ${lastErr.message}` : "no stream");
      return;
    }

    if (mySeq !== startCameraSeq) {
      stream.getTracks().forEach(t => t.stop());
      return;
    }

    activeStream = stream;
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      videoDevices = all.filter(d => d.kind === "videoinput");
      const curId = stream.getVideoTracks()[0]?.getSettings?.().deviceId;
      if (curId) activeDeviceIdx = videoDevices.findIndex(d => d.deviceId === curId);
    } catch (e) {}

    video.muted = true;
    video.playsInline = true;
    video.setAttribute("muted", "");
    video.setAttribute("playsinline", "");
    video.setAttribute("autoplay", "");

    let started = false;
    let playBlocked = false;
    const onVideoReady = () => {
      if (started) return;
      started = true;
      snapCanvas.width = video.videoWidth || 1280;
      snapCanvas.height = video.videoHeight || 720;
      if (!playBlocked) {
        updateStatus(matchActive ? "🟢 Armed (Dart 1/3)" : "⏳ Waiting for active match...", matchActive ? "ready" : "waiting");
      }
      updateDebugBar("ready");
      startDetectionLoop();
      startPreviewLoop();
    };

    const tryPlay = () => {
      const p = video.play();
      if (p && typeof p.then === "function") {
        p.then(() => {
          playBlocked = false;
          updateDebugBar("playing");
          if (video.videoWidth > 0) onVideoReady();
        }).catch((err) => {
          playBlocked = true;
          updateStatus("▶ Tap video to start camera", "waiting");
          updateDebugBar(`play blocked: ${err && err.name}`);
        });
      }
    };

    video.onloadedmetadata = () => {
      tryPlay();
      if (video.videoWidth > 0) onVideoReady();
    };
    video.oncanplay = () => {
      if (video.paused) tryPlay();
      if (video.videoWidth > 0) onVideoReady();
    };
    video.onclick = () => {
      if (video.paused) tryPlay();
    };

    video.srcObject = stream;
    tryPlay();
    if (video.readyState >= 1 && video.videoWidth > 0) onVideoReady();
    updateDebugBar("attached");
  }

  function startPreviewLoop() {
    if (previewTimer) return;
    previewTimer = setInterval(() => {
      if (previewInFlight || !video || !video.videoWidth || video.readyState < 2 || video.paused) return;
      if (boardClient && boardClient.hasSelectedBoard && !boardClient.hasSelectedBoard()) return;
      const scale = Math.min(1, 480 / video.videoWidth);
      const pw = Math.max(1, Math.round(video.videoWidth * scale));
      const ph = Math.max(1, Math.round(video.videoHeight * scale));
      if (previewCanvas.width !== pw || previewCanvas.height !== ph) {
        previewCanvas.width = pw;
        previewCanvas.height = ph;
      }
      previewCtx.drawImage(video, 0, 0, pw, ph);
      previewInFlight = true;
      previewCanvas.toBlob((blob) => {
        if (!blob) { previewInFlight = false; return; }
        const base = (sync && sync.serverBase) || "";
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 1500);
        fetch(`${base}/api/camera/preview?board=${encodeURIComponent(getActiveBoardId())}`, {
          method: "POST",
          headers: { "Content-Type": "image/jpeg" },
          body: blob,
          signal: ctrl.signal
        }).catch(() => {}).finally(() => {
          clearTimeout(t);
          previewInFlight = false;
        });
      }, "image/jpeg", 0.65);
    }, 200);
  }

  setInterval(() => updateDebugBar(), 2000);

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      const track = activeStream && activeStream.getVideoTracks()[0];
      if (!track || track.readyState === "ended") startCamera();
      else if (video && video.paused) video.play().catch(() => {});
    }
  });

  // Circle mask mapping CSS guide circle to analysis canvas pixels (accounting for object-fit: cover)
  let maskKey = "";
  let mask = null;
  let maskCount = procW * procH;
  function updateMask() {
    const guide = document.querySelector(".cam-overlay-guide");
    const wrap = video.parentElement;
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!guide || !wrap || !vw || !vh) { mask = null; maskCount = procW * procH; maskKey = ""; return; }
    const W = wrap.clientWidth, H = wrap.clientHeight, r = guide.offsetWidth / 2;
    const key = `${vw}x${vh}_${W}x${H}_${r}`;
    if (key === maskKey) return;
    maskKey = key;
    const s = Math.max(W / vw, H / vh);
    const rx = (r / s) * (procW / vw);
    const ry = (r / s) * (procH / vh);
    mask = new Uint8Array(procW * procH);
    maskCount = 0;
    for (let y = 0; y < procH; y++) {
      for (let x = 0; x < procW; x++) {
        const dx = (x + 0.5 - procW / 2) / rx;
        const dy = (y + 0.5 - procH / 2) / ry;
        if (dx * dx + dy * dy <= 1) { mask[y * procW + x] = 1; maskCount++; }
      }
    }
    if (maskCount === 0) { mask = null; maskCount = procW * procH; }
    // Refresh cached means for new mask geometry without losing emptyBoardRef mid-visit
    prevFrame = null;
    refFrame = null;
    idleFrameHistory.length = 0;
    if (hasDartsInBoard || waitingForClear) {
      recomputeMean(emptyBoardRef);
      recomputeMean(preClearRef);
    } else {
      emptyBoardRef = null;
      preClearRef = null;
    }
  }

  function recomputeMean(frame) {
    if (!frame || !frame.gray) return;
    let sum = 0;
    for (let p = 0; p < frame.gray.length; p++) {
      if (!mask || mask[p]) sum += frame.gray[p];
    }
    frame.mean = maskCount > 0 ? sum / maskCount : 0;
  }

  // Single-pass RGBA -> grayscale Uint8Array + masked mean luminance
  function extractLuma(rgba) {
    const gray = new Uint8Array(procW * procH);
    let sum = 0;
    for (let i = 0, p = 0; p < gray.length; i += 4, p++) {
      const g = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114) / 1000;
      gray[p] = g;
      if (!mask || mask[p]) sum += g;
    }
    return { gray, mean: maskCount > 0 ? sum / maskCount : 0 };
  }

  // Exposure-normalized circle difference between two luma frames
  function diffFrames(a, b) {
    if (!a || !b) return 0;
    const g1 = a.gray;
    const g2 = b.gray;
    const meanShift = a.mean - b.mean;
    let diffPixels = 0;
    for (let p = 0; p < g1.length; p++) {
      if (mask && !mask[p]) continue;
      if (Math.abs((g1[p] - g2[p]) - meanShift) > PIXEL_DIFF_THRESHOLD) {
        diffPixels++;
      }
    }
    return diffPixels / maskCount;
  }

  // Main real-time frame processing loop
  function processFrame() {
    if (video.readyState < 2) {
      animFrameId = requestAnimationFrame(processFrame);
      return;
    }

    updateMask();
    procCtx.drawImage(video, 0, 0, procW, procH);
    const curFrame = extractLuma(procCtx.getImageData(0, 0, procW, procH).data);

    if (!prevFrame) {
      prevFrame = curFrame;
      refFrame = curFrame;
      if (!emptyBoardRef) emptyBoardRef = curFrame;
      idleFrameHistory.push(curFrame);
      animFrameId = requestAnimationFrame(processFrame);
      return;
    }

    const motionRatio = diffFrames(curFrame, prevFrame);
    prevFrame = curFrame;

    // Update UI motion meter
    const motionPct = Math.min(motionRatio * 100, 25);
    if (motionMeter) {
      motionMeter.style.width = `${(motionPct / 25) * 100}%`;
      if (motionRatio > RETRIEVAL_CUTOFF) motionMeter.style.background = "var(--danger, #ff4d4f)";
      else if (motionRatio > sensitivity) motionMeter.style.background = "var(--accent-gold, #e3b341)";
      else motionMeter.style.background = "var(--accent-blue, #58a6ff)";
    }
    if (motionText) motionText.textContent = `${(motionRatio * 100).toFixed(2)}%`;
    if (circleText && refFrame) circleText.textContent = `${(diffFrames(curFrame, refFrame) * 100).toFixed(2)}%`;

    if (!matchActive) {
      emptyBoardRef = curFrame;
      refFrame = curFrame;
      animFrameId = requestAnimationFrame(processFrame);
      return;
    }

    const now = performance.now();

    if (detectState === "IDLE") {
      if (motionRatio >= sensitivity) {
        detectState = "IN_MOTION";
        motionStartTime = now;
        peakMotion = motionRatio;
        isRetrievalEvent = (motionRatio >= RETRIEVAL_CUTOFF);
        if (idleFrameHistory.length > 0) {
          refFrame = idleFrameHistory[0];
          if (!hasDartsInBoard && !waitingForClear) emptyBoardRef = idleFrameHistory[0];
        }
        if (waitingForClear) {
          updateStatus("🖐️ Clearing Board...", "retrieval");
        } else if (!visitDisarmed && getNextFreeSlot() > 0) {
          updateStatus(`🟡 Dart ${getNextFreeSlot()}/3 Incoming...`, "motion");
        }
      } else {
        idleFrameHistory.push(curFrame);
        if (idleFrameHistory.length > 4) idleFrameHistory.shift();
        refFrame = idleFrameHistory[0];
        if (!hasDartsInBoard && !waitingForClear) emptyBoardRef = idleFrameHistory[0];
      }
    } else if (detectState === "IN_MOTION") {
      if (motionRatio > peakMotion) peakMotion = motionRatio;
      if (motionRatio >= RETRIEVAL_CUTOFF) isRetrievalEvent = true;

      if (motionRatio < sensitivity || (!isRetrievalEvent && (now - motionStartTime) > 350 && motionRatio < sensitivity * 2)) {
        detectState = "SETTLING";
        settleStartTime = now;
        if (!waitingForClear && !visitDisarmed && getNextFreeSlot() > 0) {
          updateStatus(`⏳ Capturing Dart ${getNextFreeSlot()}/3...`, "settling");
        }
      }
    } else if (detectState === "SETTLING") {
      if (motionRatio >= sensitivity * 1.5) {
        detectState = "IN_MOTION";
        if (motionRatio > peakMotion) peakMotion = motionRatio;
        if (motionRatio >= RETRIEVAL_CUTOFF) isRetrievalEvent = true;
      } else if (now - settleStartTime >= SETTLE_DELAY_MS) {
        handleSettledMotion(curFrame);
        detectState = "IDLE";
        peakMotion = 0;
        isRetrievalEvent = false;
      }
    }

    animFrameId = requestAnimationFrame(processFrame);
  }

  function startDetectionLoop() {
    if (animFrameId) cancelAnimationFrame(animFrameId);
    animFrameId = requestAnimationFrame(processFrame);
  }

  function handleSettledMotion(settled) {
    // 1. Waiting for darts from previous visit to be pulled out
    if (waitingForClear) {
      const diffFromEmpty = emptyBoardRef ? diffFrames(settled, emptyBoardRef) : 0;
      const diffFromDarts = preClearRef ? diffFrames(settled, preClearRef) : 1;
      const retrievedAndChanged = (isRetrievalEvent || peakMotion >= RETRIEVAL_CUTOFF) && diffFromDarts >= sensitivity;
      const returnedToEmpty = diffFromEmpty < sensitivity * 1.5;

      idleFrameHistory.length = 0;
      idleFrameHistory.push(settled);
      refFrame = settled;

      if (returnedToEmpty || retrievedAndChanged) {
        waitingForClear = false;
        hasDartsInBoard = false;
        preClearRef = null;
        emptyBoardRef = settled;
        renderThumbnails();
        updateStatus("🟢 Armed (Dart 1/3)", "ready");
      } else {
        updateStatus("🖐️ Pull Darts to Arm Next Visit", "retrieval");
      }
      return;
    }

    // 2. Hand/body retrieval inside circle during active visit
    if (isRetrievalEvent || peakMotion >= RETRIEVAL_CUTOFF) {
      idleFrameHistory.length = 0;
      idleFrameHistory.push(settled);
      refFrame = settled;
      const count = getCapturedCount();
      if (count > 0) {
        const diffFromEmpty = emptyBoardRef ? diffFrames(settled, emptyBoardRef) : 0;
        if (count >= 3 || diffFromEmpty < sensitivity * 1.5) {
          visitDisarmed = true;
          hasDartsInBoard = false;
          emptyBoardRef = settled;
          renderThumbnails();
          updateStatus(`🔒 Board Cleared (${count}d held) — Enter Score`, "retrieval");
        } else {
          updateStatus(`🟢 Armed (Dart ${getNextFreeSlot()}/3) — ${count} Staged`, "ready");
        }
      } else if (!visitDisarmed) {
        emptyBoardRef = settled;
        updateStatus("🚶 Retrieval Ignored — Board Cleared", "retrieval");
        setTimeout(() => {
          if (matchActive && !visitDisarmed && !waitingForClear && getCapturedCount() === 0) {
            updateStatus("🟢 Armed (Dart 1/3)", "ready");
          }
        }, 1000);
      }
      return;
    }

    // 3. Disarmed or all 3 slots filled
    const nextSlot = getNextFreeSlot();
    if (visitDisarmed || nextSlot === 0) {
      idleFrameHistory.length = 0;
      idleFrameHistory.push(settled);
      refFrame = settled;
      return;
    }

    // 4. Verify a new dart appeared inside the circle
    const circleChangeRatio = refFrame ? diffFrames(settled, refFrame) : 1;
    const nowMs = performance.now();
    idleFrameHistory.length = 0;
    idleFrameHistory.push(settled);
    refFrame = settled;

    if (circleChangeRatio < sensitivity || (nowMs - lastCaptureTime) < CAPTURE_COOLDOWN_MS) {
      updateStatus(`🟢 Armed (Dart ${nextSlot}/3)`, "ready");
      return;
    }

    lastCaptureTime = nowMs;
    captureAndUploadDart(nextSlot);
  }

  // Capture full-res JPEG and upload to server
  function captureAndUploadDart(targetSlot) {
    if (!video.videoWidth || !matchActive) return;
    snapCanvas.width = video.videoWidth;
    snapCanvas.height = video.videoHeight;
    snapCtx.drawImage(video, 0, 0, snapCanvas.width, snapCanvas.height);

    const ts = new Date().toISOString().replace(/[-:]/g, "").replace("T", "_").slice(0, 15);
    const capturedAtMs = Date.now();
    const dataUri = snapCanvas.toDataURL("image/jpeg", 0.88);

    capturedThumbs[targetSlot - 1] = dataUri;
    localOnlySlots[targetSlot - 1] = true;
    hasDartsInBoard = true;
    const count = getCapturedCount();
    if (count >= 3) visitDisarmed = true;
    renderThumbnails();

    updateStatus(`📸 Dart ${targetSlot}/3 Staged (Saved after score)`, "capture");

    const payload = {
      boardId: getActiveBoardId(),
      visitKey: activeVisitKey,
      matchId: currentMatchId,
      legIndex: currentLegIndex,
      visitNumber: currentVisitNumber,
      dartIndex: targetSlot,
      timestamp: ts,
      capturedAtMs,
      imageBase64: dataUri
    };

    const base = (sync && sync.serverBase) || "";
    abortSlotUpload(targetSlot);
    const controller = new AbortController();
    inFlightUploads[targetSlot] = controller;
    const myGen = visitGen;
    const timeout = setTimeout(() => controller.abort(), 4000);

    fetch(`${base}/api/capture`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal
    }).then(res => {
      clearTimeout(timeout);
      if (inFlightUploads[targetSlot] === controller) delete inFlightUploads[targetSlot];
      if (myGen !== visitGen || controller.signal.aborted) return;
      if (!res.ok) throw new Error(`Server returned ${res.status}`);
      if (payload.visitKey === activeVisitKey) {
        localOnlySlots[targetSlot - 1] = false;
        if (!waitingForClear) {
          const c = getCapturedCount();
          if (c >= 3) {
            updateStatus("🎯 3/3 Staged — Enter Score & Pull Darts", "ready");
          } else {
            updateStatus(`🟢 Armed (Dart ${getNextFreeSlot()}/3) — ${c} Staged`, "ready");
          }
        }
      }
    }).catch(() => {
      clearTimeout(timeout);
      if (inFlightUploads[targetSlot] === controller) delete inFlightUploads[targetSlot];
      if (controller.signal.aborted || myGen !== visitGen) return;
      queueOfflineFallback(payload, targetSlot);
    });
  }

  function queueOfflineFallback(payload, targetSlot) {
    if (!fallbackQueue.some(item => item.visitKey === payload.visitKey && item.dartIndex === payload.dartIndex)) {
      if (fallbackQueue.length >= MAX_FALLBACK_QUEUE) fallbackQueue.shift();
      fallbackQueue.push(payload);
    }
    if (fallbackNotice) fallbackNotice.style.display = "block";
    updateStatus(`💾 Upload queued offline (Dart ${targetSlot}/3)`, "error");
    setTimeout(() => {
      if (!matchActive || waitingForClear) return;
      const next = getNextFreeSlot();
      if (next > 0) updateStatus(`🟢 Armed (Dart ${next}/3)`, "ready");
      else updateStatus("🎯 All 3 Darts Captured", "ready");
    }, 2500);
  }

  async function flushOfflineFallbacks() {
    if (isFlushingFallbacks || !fallbackQueue.length) return;
    isFlushingFallbacks = true;
    const base = (sync && sync.serverBase) || "";
    for (const item of [...fallbackQueue]) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        const r = await fetch(`${base}/api/capture`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(item),
          signal: controller.signal
        });
        if (r.ok || (r.status >= 400 && r.status < 500)) {
          const idx = fallbackQueue.findIndex(q => q.visitKey === item.visitKey && q.dartIndex === item.dartIndex);
          if (idx !== -1) fallbackQueue.splice(idx, 1);
          if (r.ok && item.visitKey === activeVisitKey && item.dartIndex >= 1 && item.dartIndex <= 3) {
            localOnlySlots[item.dartIndex - 1] = false;
          }
        }
      } catch (e) {
      } finally {
        clearTimeout(timeout);
      }
    }
    if (fallbackNotice) fallbackNotice.style.display = fallbackQueue.length > 0 ? "block" : "none";
    isFlushingFallbacks = false;
  }

  setInterval(flushOfflineFallbacks, 8000);
  window.addEventListener("online", flushOfflineFallbacks);

  // Sync listener: auto-update visit key & enter WAIT_FOR_CLEAR if darts are still in board
  function onGameState(state) {
    if (!state || !state.id || state.active === false) {
      matchActive = false;
      activeVisitKey = "";
      resetVisit(true);
      updateStatus("⏳ Waiting for active match...", "waiting");
      return;
    }

    const newMatchId = state.id;
    const newLeg = state.currentLegIndex || 1;
    const newVisitNum = state.currentVisitNumber || 1;
    const newKey = state.activeVisitKey || `${newMatchId}_L${newLeg}_V${newVisitNum}`;

    if (state.isFinished) {
      matchActive = true;
      wasFinished = true;
      visitDisarmed = true;
      renderThumbnails();
      updateStatus(`🏆 Match Finished (${state.winner})`, "ready");
      return;
    }

    const wasActive = matchActive;
    matchActive = true;

    if (wasFinished) {
      wasFinished = false;
      visitDisarmed = false;
      if (newKey === activeVisitKey) {
        renderThumbnails();
        const c = getCapturedCount();
        updateStatus(c >= 3 ? "🎯 3/3 Staged — Enter Score & Pull Darts" : `🟢 Armed (Dart ${getNextFreeSlot()}/3)`, "ready");
        syncStagedFromServer(newKey);
      }
    }

    if (newKey !== activeVisitKey) {
      previousVisitKey = activeVisitKey;
      activeVisitKey = newKey;
      currentMatchId = newMatchId;
      currentLegIndex = newLeg;
      currentVisitNumber = newVisitNum;

      if (wasActive && hasDartsInBoard) {
        enterWaitForClear();
      } else {
        resetVisit();
      }
      syncStagedFromServer(newKey);
    }
    updateVisitDisplay();
  }

  function initUIListeners() {
    const btnManualSnap = document.getElementById("cam-btn-manual-snap");
    if (btnManualSnap) {
      btnManualSnap.addEventListener("click", () => {
        if (!matchActive) {
          alert("Start a match on the scorer first.");
          return;
        }
        waitingForClear = false;
        const nextSlot = getNextFreeSlot();
        if (nextSlot > 0) {
          captureAndUploadDart(nextSlot);
        } else {
          alert("All 3 darts captured for this visit. Clear or reset turn to snap more.");
        }
      });
    }

    const btnSwitch = document.getElementById("cam-btn-switch");
    if (btnSwitch) {
      btnSwitch.addEventListener("click", () => {
        if (videoDevices.length > 1) {
          activeDeviceIdx = (activeDeviceIdx + 1) % videoDevices.length;
          startCamera(videoDevices[activeDeviceIdx].deviceId);
        } else {
          startCamera();
        }
      });
    }

    const btnResetTurn = document.getElementById("cam-btn-reset-turn");
    if (btnResetTurn) {
      btnResetTurn.addEventListener("click", () => {
        if (activeVisitKey) {
          App.purgeFallbackQueue(fallbackQueue, activeVisitKey, null);
          if (fallbackNotice) fallbackNotice.style.display = fallbackQueue.length > 0 ? "block" : "none";
        }
        resetVisit();
        if (!activeVisitKey) return;
        const base = (sync && sync.serverBase) || "";
        fetch(`${base}/api/camera/reset`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ visitKey: activeVisitKey, boardId: getActiveBoardId() })
        }).catch(() => {});
      });
    }

    // Individual delete buttons (sparse slot deletion)
    for (let i = 1; i <= 3; i++) {
      const btnDel = document.getElementById(`cam-del-${i}`);
      if (btnDel) {
        btnDel.addEventListener("click", (e) => {
          e.stopPropagation();
          abortSlotUpload(i);
          capturedThumbs[i - 1] = null;
          localOnlySlots[i - 1] = false;
          App.purgeFallbackQueue(fallbackQueue, activeVisitKey, i);
          if (fallbackNotice) fallbackNotice.style.display = fallbackQueue.length > 0 ? "block" : "none";
          visitDisarmed = false;
          hasDartsInBoard = getCapturedCount() > 0;
          renderThumbnails();
          updateStatus(`Discarded Dart ${i} — Armed (Dart ${getNextFreeSlot()}/3)`, "ready");
          const base = (sync && sync.serverBase) || "";
          fetch(`${base}/api/camera/reset`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ visitKey: activeVisitKey, dartIndex: i, boardId: getActiveBoardId() })
          }).catch(() => {});
        });
      }
    }

    // Settings drawer (2 knobs: Sensitivity + Circle Size)
    const btnSettings = document.getElementById("cam-btn-settings");
    const settingsPanel = document.getElementById("cam-settings-panel");
    if (btnSettings && settingsPanel) {
      btnSettings.addEventListener("click", () => {
        const isHidden = settingsPanel.style.display === "none";
        settingsPanel.style.display = isHidden ? "block" : "none";
        btnSettings.textContent = isHidden ? "✕ Close Settings" : "⚙️ Tuning";
      });
    }

    const sliderSens = document.getElementById("slider-impact-sens");
    const valSens = document.getElementById("val-impact-sens");
    if (sliderSens && valSens) {
      sliderSens.value = (sensitivity * 100).toFixed(2);
      valSens.textContent = `${(sensitivity * 100).toFixed(2)}%`;
      sliderSens.addEventListener("input", (e) => {
        sensitivity = parseFloat(e.target.value) / 100;
        localStorage.setItem("cam_v2_move_sens", String(sensitivity));
        valSens.textContent = `${parseFloat(e.target.value).toFixed(2)}%`;
      });
    }

    const sliderCircleSize = document.getElementById("slider-circle-size");
    const valCircleSize = document.getElementById("val-circle-size");
    if (sliderCircleSize && valCircleSize) {
      sliderCircleSize.value = String(circleSizePx);
      valCircleSize.textContent = `${circleSizePx}px`;
      sliderCircleSize.addEventListener("input", (e) => {
        circleSizePx = parseInt(e.target.value, 10);
        localStorage.setItem("cam_v2_circle_px", String(circleSizePx));
        valCircleSize.textContent = `${circleSizePx}px`;
        if (guideEl) {
          guideEl.style.width = `${circleSizePx}px`;
          guideEl.style.height = `${circleSizePx}px`;
        }
        maskKey = "";
      });
    }

    const btnRetryFallbacks = document.getElementById("cam-btn-retry-fallbacks");
    if (btnRetryFallbacks) {
      btnRetryFallbacks.addEventListener("click", async () => {
        if (!fallbackQueue.length) return;
        btnRetryFallbacks.textContent = "Uploading...";
        await flushOfflineFallbacks();
        if (!fallbackQueue.length) {
          alert("All queued offline photos uploaded successfully!");
        } else {
          alert(`${fallbackQueue.length} photos still could not be uploaded.`);
          btnRetryFallbacks.textContent = `Retry Upload (${fallbackQueue.length})`;
        }
      });
    }
  }

  initUIListeners();
  boardClient = App.initBoardClient ? App.initBoardClient(sync, {
    screen: "camera",
    badgeEls: [document.getElementById("cam-board-btn")],
    onBoardChange: () => {
      matchActive = false;
      wasFinished = false;
      currentMatchId = "";
      activeVisitKey = "";
      previousVisitKey = "";
      hasDartsInBoard = false;
      resetVisit(true);
      updateStatus("⏳ Waiting for active match...", "waiting");
    }
  }) : null;
  sync.onState(onGameState);
  sync.onCamera((payload) => {
    if (!payload) return;
    if (payload.reset && (!payload.visitKey || payload.visitKey === activeVisitKey)) {
      App.purgeFallbackQueue(fallbackQueue, payload.visitKey || activeVisitKey, null);
      if (fallbackNotice) fallbackNotice.style.display = fallbackQueue.length > 0 ? "block" : "none";
      resetVisit(true);
      updateStatus(matchActive ? "🟢 Armed (Dart 1/3)" : "⏳ Waiting for active match...", matchActive ? "ready" : "waiting");
      return;
    }
    if (payload.committed && (payload.visitKey === activeVisitKey || payload.visitKey === previousVisitKey)) {
      const n = (payload.savedFiles && payload.savedFiles.length) || 0;
      if (!waitingForClear) updateStatus(`💾 Saved ${n} photo(s) with stats!`, "ready");
      return;
    }
    if (payload.visitKey === activeVisitKey && Array.isArray(payload.thumbs)) {
      App.mergeCameraSlots(capturedThumbs, localOnlySlots, payload.thumbs, resolveThumbUri);
      const count = getCapturedCount();
      hasDartsInBoard = count > 0;
      if (count > 0) {
        waitingForClear = false;
        visitDisarmed = count >= 3 || Boolean(payload.visitEndedEarly);
        renderThumbnails();
        if (!payload.visitEndedEarly) {
          if (count >= 3) updateStatus("🎯 3/3 Staged — Enter Score & Pull Darts", "ready");
          else updateStatus(`🟢 Armed (Dart ${getNextFreeSlot()}/3) — ${count} Staged`, "ready");
        }
      } else {
        if (!payload.visitEndedEarly) visitDisarmed = false;
        renderThumbnails();
      }
    }
    if (payload.visitEndedEarly && payload.visitKey === activeVisitKey) {
      visitDisarmed = true;
      const d = payload.dartsCount || getCapturedCount();
      renderThumbnails();
      if (payload.bust) updateStatus(`💥 Bust (${d}d) — Pull Darts`, "retrieval");
      else if (payload.legWon) updateStatus(`🎯 Checkout (${d}d) — Pull Darts`, "ready");
    }
  });
  sync.request();
  startCamera();
};
