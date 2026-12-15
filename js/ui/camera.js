// Dartboard Camera Controller (?screen=camera)
// Frame-difference motion detection, dart impact capture, retrieval rejection, and dataset upload
window.App = window.App || {};

App.initCamera = function() {
  const mainApp = document.getElementById("main-app-container");
  const spectatorScreen = document.getElementById("spectator-screen");
  const remoteScreen = document.getElementById("remote-screen");
  const cameraScreen = document.getElementById("camera-screen");

  if (mainApp) mainApp.style.display = "none";
  if (spectatorScreen) spectatorScreen.style.display = "none";
  if (remoteScreen) remoteScreen.style.display = "none";
  if (cameraScreen) cameraScreen.style.display = "flex";

  const sync = new SyncHub(false);
  App.sync = sync;

  // Active match/visit state
  let currentMatchId = "match_live";
  let currentLegIndex = 1;
  let currentVisitNumber = 1;
  let activeVisitKey = `${currentMatchId}_L${currentLegIndex}_V${currentVisitNumber}`;

  // Motion detection settings & state (persisted in localStorage, v2 keys for circle-only per-dart capture)
  let minMotionThreshold = parseFloat(localStorage.getItem("cam_v2_move_sens")) || 0.0008;   // 0.08% circle movement trigger
  let minCircleThreshold = parseFloat(localStorage.getItem("cam_v2_circle_sens")) || 0.0008; // 0.08% circle-only new dart presence
  let retrievalCutoff = parseFloat(localStorage.getItem("cam_v2_ret_cutoff")) || 0.14;       // >14% circle changed = hand pulling darts out
  let settleDelayMs = parseInt(localStorage.getItem("cam_v2_settle_ms"), 10) || 180;         // 180ms motionless inside circle before snapping each dart
  let pixelDiffThreshold = parseInt(localStorage.getItem("cam_v2_pixel_thresh"), 10) || 20;  // 0-255 grayscale diff threshold
  let circleSizePx = parseInt(localStorage.getItem("cam_v2_circle_px"), 10) || 240;          // Target circle diameter in CSS px
  let lastCaptureTime = 0;
  const captureCooldownMs = 280;

  let dartCount = 0;
  let visitDisarmed = false;
  const capturedThumbs = [null, null, null];
  let previousVisitKey = "";
  const CAM_FALLBACK_KEY = "cam_offline_fallback_queue";
  function loadFallbackQueue() {
    try {
      return JSON.parse(localStorage.getItem(CAM_FALLBACK_KEY) || "[]");
    } catch (e) {
      return [];
    }
  }
  function saveFallbackQueue(q) {
    try {
      localStorage.setItem(CAM_FALLBACK_KEY, JSON.stringify(q));
    } catch (e) {}
  }
  const fallbackQueue = loadFallbackQueue();

  // Detection pipeline state machine
  // States: "IDLE", "IN_MOTION", "SETTLING"
  let detectState = "IDLE";
  let motionStartTime = 0;
  let settleStartTime = 0;
  let peakMotion = 0;
  let isRetrievalEvent = false;

  // Video & Canvas elements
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
  const statusBadge = document.getElementById("cam-status-badge");
  const visitKeyBadge = document.getElementById("cam-visit-key-badge");
  const fallbackNotice = document.getElementById("cam-fallback-notice");
  if (fallbackNotice && fallbackQueue.length > 0) {
    fallbackNotice.style.display = "block";
  }

  // Analysis offscreen canvas (160x120 for fast ~20-30 FPS diff)
  const procW = 160;
  const procH = 120;
  const procCanvas = document.createElement("canvas");
  procCanvas.width = procW;
  procCanvas.height = procH;
  const procCtx = procCanvas.getContext("2d", { willReadFrequently: true });

  // Full-res snapshot canvas
  const snapCanvas = document.createElement("canvas");
  const snapCtx = snapCanvas.getContext("2d");

  let prevFrameData = null;
  let refFrameData = null;
  let emptyBoardRefData = null;
  const idleFrameHistory = [];
  let animFrameId = null;

  function updateStatus(text, type = "normal") {
    if (!statusBadge) return;
    statusBadge.textContent = text;
    statusBadge.className = `cam-badge cam-badge-${type}`;
  }

  function updateVisitDisplay() {
    if (visitKeyBadge) {
      visitKeyBadge.textContent = `${activeVisitKey} (${dartCount}/3)`;
    }
  }

  function renderThumbnails() {
    for (let i = 1; i <= 3; i++) {
      const slot = document.getElementById(`cam-slot-${i}`);
      const img = document.getElementById(`cam-thumb-${i}`);
      const btnDel = document.getElementById(`cam-del-${i}`);
      const dataUri = capturedThumbs[i - 1];

      if (slot) {
        if (!visitDisarmed && i === dartCount + 1 && dartCount < 3) slot.classList.add("next-target");
        else slot.classList.remove("next-target");
      }

      if (img) {
        if (dataUri) {
          img.src = dataUri;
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

  function resetVisit(keepStatus = false) {
    dartCount = 0;
    visitDisarmed = false;
    capturedThumbs[0] = null;
    capturedThumbs[1] = null;
    capturedThumbs[2] = null;
    detectState = "IDLE";
    isRetrievalEvent = false;
    peakMotion = 0;
    idleFrameHistory.length = 0;
    renderThumbnails();
    if (!keepStatus) {
      updateStatus(`🟢 Armed (Dart 1/3)`, "ready");
    }
  }

  // Camera initialization with fallbacks
  async function startCamera() {
    updateStatus("Connecting camera...", "waiting");
    const constraints = [
      { video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false },
      { video: { facingMode: { ideal: "environment" } }, audio: false },
      { video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
      { video: true, audio: false }
    ];

    let stream = null;
    for (const c of constraints) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(c);
        if (stream) break;
      } catch (e) {}
    }

    if (!stream) {
      updateStatus("❌ Camera Access Denied / Unavailable", "error");
      return;
    }

    video.srcObject = stream;
    video.onloadedmetadata = () => {
      video.play().catch(() => {});
      snapCanvas.width = video.videoWidth || 1280;
      snapCanvas.height = video.videoHeight || 720;
      updateStatus("🟢 Armed (Dart 1/3)", "ready");
      startDetectionLoop();
    };
  }

  // Circle mask: only pixels inside the on-screen guide circle count as motion.
  // Maps the CSS circle to analysis pixels, accounting for object-fit: cover cropping.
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
    const s = Math.max(W / vw, H / vh);  // cover scale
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
  }

  // Mean grayscale luminance for exposure normalization (auto-exposure / lighting compensation)
  function computeMeanGray(data, activeMask, count) {
    let sum = 0;
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      if (activeMask && !activeMask[p]) continue;
      sum += (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
    }
    return count > 0 ? (sum / count) : 0;
  }

  // Frame difference calculation: useCircle=false for full-image movement, useCircle=true for circle-only dart detection
  function computeDifference(currentData, previousData, useCircle = false) {
    if (useCircle) updateMask();
    let diffPixels = 0;
    const curr = currentData.data;
    const prev = previousData.data;
    const activeMask = useCircle ? mask : null;
    const denom = (useCircle && mask) ? maskCount : (procW * procH);
    const meanShift = computeMeanGray(curr, activeMask, denom) - computeMeanGray(prev, activeMask, denom);

    for (let i = 0, p = 0; i < curr.length; i += 4, p++) {
      if (activeMask && !activeMask[p]) continue;
      const g1 = (curr[i] * 299 + curr[i + 1] * 587 + curr[i + 2] * 114) / 1000;
      const g2 = (prev[i] * 299 + prev[i + 1] * 587 + prev[i + 2] * 114) / 1000;
      if (Math.abs((g1 - g2) - meanShift) > pixelDiffThreshold) {
        diffPixels++;
      }
    }
    return diffPixels / denom;
  }

  // Main real-time frame processing loop
  function processFrame() {
    if (video.readyState < 2) {
      animFrameId = requestAnimationFrame(processFrame);
      return;
    }

    procCtx.drawImage(video, 0, 0, procW, procH);
    const currentFrameData = procCtx.getImageData(0, 0, procW, procH);

    if (!prevFrameData) {
      prevFrameData = currentFrameData;
      refFrameData = currentFrameData;
      emptyBoardRefData = currentFrameData;
      idleFrameHistory.push(currentFrameData);
      animFrameId = requestAnimationFrame(processFrame);
      return;
    }

    // Circle-only movement detection so body/arm movement outside the board never blocks Dart 2 or Dart 3
    const motionRatio = computeDifference(currentFrameData, prevFrameData, true);
    prevFrameData = currentFrameData;

    // Update UI motion meter
    const motionPct = Math.min(motionRatio * 100, 25);
    if (motionMeter) {
      motionMeter.style.width = `${(motionPct / 25) * 100}%`;
      if (motionRatio > retrievalCutoff) {
        motionMeter.style.background = "var(--danger, #ff4d4f)";
      } else if (motionRatio > minMotionThreshold) {
        motionMeter.style.background = "var(--accent-gold, #e3b341)";
      } else {
        motionMeter.style.background = "var(--accent-blue, #58a6ff)";
      }
    }
    if (motionText) {
      motionText.textContent = `${(motionRatio * 100).toFixed(2)}%`;
    }
    if (circleText && refFrameData) {
      const cRatio = computeDifference(currentFrameData, refFrameData, true);
      circleText.textContent = `${(cRatio * 100).toFixed(2)}%`;
    }

    const now = performance.now();

    // State machine (strictly inside the dartboard circle)
    if (detectState === "IDLE") {
      if (motionRatio >= minMotionThreshold) {
        detectState = "IN_MOTION";
        motionStartTime = now;
        peakMotion = motionRatio;
        isRetrievalEvent = (motionRatio >= retrievalCutoff);
        // Lock in a clean pre-motion reference frame from before the dart entered the circle
        if (idleFrameHistory.length > 0) {
          refFrameData = idleFrameHistory[0];
          if (dartCount === 0) emptyBoardRefData = idleFrameHistory[0];
        }
        if (!visitDisarmed) {
          updateStatus(`🟡 Dart ${dartCount + 1}/3 Incoming...`, "motion");
        }
      } else {
        // Keep a 4-frame rolling buffer while idle so refFrameData is always clean before impact
        idleFrameHistory.push(currentFrameData);
        if (idleFrameHistory.length > 4) idleFrameHistory.shift();
        refFrameData = idleFrameHistory[0];
        if (dartCount === 0) emptyBoardRefData = idleFrameHistory[0];
      }
    } else if (detectState === "IN_MOTION") {
      if (motionRatio > peakMotion) peakMotion = motionRatio;
      if (motionRatio >= retrievalCutoff) isRetrievalEvent = true;

      // When circle motion drops below threshold (or dart impact vibration finishes after 350ms), start settling timer
      if (motionRatio < minMotionThreshold || (!isRetrievalEvent && (now - motionStartTime) > 350 && motionRatio < minMotionThreshold * 2)) {
        detectState = "SETTLING";
        settleStartTime = now;
        if (!visitDisarmed) {
          updateStatus(`⏳ Capturing Dart ${dartCount + 1}/3...`, "settling");
        }
      }
    } else if (detectState === "SETTLING") {
      // If motion inside circle kicks back up, return to IN_MOTION
      if (motionRatio >= minMotionThreshold * 1.5) {
        detectState = "IN_MOTION";
        if (motionRatio > peakMotion) peakMotion = motionRatio;
        if (motionRatio >= retrievalCutoff) isRetrievalEvent = true;
      } else if (now - settleStartTime >= settleDelayMs) {
        // Settled!
        handleSettledMotion(currentFrameData);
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

  // Handle settled motion event
  function handleSettledMotion(settledFrameData) {
    const settled = settledFrameData || procCtx.getImageData(0, 0, procW, procH);

    // Check if event was a retrieval (large hand/body motion inside the circle)
    if (isRetrievalEvent || peakMotion >= retrievalCutoff) {
      idleFrameHistory.length = 0;
      idleFrameHistory.push(settled);
      refFrameData = settled;
      if (dartCount > 0) {
        // Only lock visit if darts were actually removed (board returned close to empty baseline) or all 3 darts were already thrown
        const diffFromEmpty = emptyBoardRefData ? computeDifference(settled, emptyBoardRefData, true) : 0;
        if (dartCount >= 3 || diffFromEmpty < minCircleThreshold * 1.5) {
          visitDisarmed = true;
          renderThumbnails();
          updateStatus(`🔒 Board Cleared (${dartCount}d held) — Enter Score`, "retrieval");
        } else {
          updateStatus(`🟢 Armed (Dart ${dartCount + 1}/3) — ${dartCount} Staged`, "ready");
        }
      } else if (!visitDisarmed) {
        emptyBoardRefData = settled;
        updateStatus("🚶 Retrieval Ignored — Board Cleared", "retrieval");
        setTimeout(() => {
          if (!visitDisarmed) {
            updateStatus("🟢 Armed (Dart 1/3)", "ready");
          }
        }, 1000);
      }
      return;
    }

    if (visitDisarmed || dartCount >= 3) {
      idleFrameHistory.length = 0;
      idleFrameHistory.push(settled);
      refFrameData = settled;
      return;
    }

    // Dart detection inside the circle only: verify a new dart appeared vs previous frame (empty board or previous dart)
    const circleChangeRatio = refFrameData ? computeDifference(settled, refFrameData, true) : 1;
    const nowMs = performance.now();
    idleFrameHistory.length = 0;
    idleFrameHistory.push(settled);
    refFrameData = settled;

    if (circleChangeRatio < minCircleThreshold || (nowMs - lastCaptureTime) < captureCooldownMs) {
      updateStatus(`🟢 Armed (Dart ${dartCount + 1}/3)`, "ready");
      return;
    }

    lastCaptureTime = nowMs;
    captureAndUploadDart(dartCount + 1);
  }

  // Capture high-res JPEG and upload
  function captureAndUploadDart(targetIndex) {
    if (!video.videoWidth) return;
    snapCanvas.width = video.videoWidth;
    snapCanvas.height = video.videoHeight;
    snapCtx.drawImage(video, 0, 0, snapCanvas.width, snapCanvas.height);

    const ts = new Date().toISOString().replace(/[-:]/g, "").replace("T", "_").slice(0, 15);
    const dataUri = snapCanvas.toDataURL("image/jpeg", 0.88);

    dartCount = targetIndex;
    if (dartCount >= 3) visitDisarmed = true;
    capturedThumbs[targetIndex - 1] = dataUri;
    renderThumbnails();

    updateStatus(`📸 Dart ${targetIndex}/3 Staged (Saved after score)`, "capture");

    const payload = {
      visitKey: activeVisitKey,
      matchId: currentMatchId,
      legIndex: currentLegIndex,
      visitNumber: currentVisitNumber,
      dartIndex: targetIndex,
      timestamp: ts,
      imageBase64: dataUri
    };

    const base = (sync && sync.serverBase) || "";
    const uploadUrl = `${base}/api/capture`;

    // Attempt instant upload with 4s timeout
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);

    fetch(uploadUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal
    }).then(res => {
      clearTimeout(timeout);
      if (res.ok) {
        if (dartCount >= 3) {
          updateStatus(`🎯 3/3 Staged — Pull Darts & Enter Score`, "ready");
        } else {
          updateStatus(`🟢 Armed (Dart ${dartCount + 1}/3) — ${targetIndex} Staged`, "ready");
        }
      } else {
        throw new Error(`Server returned ${res.status}`);
      }
    }).catch(err => {
      clearTimeout(timeout);
      saveLocalFallback(payload, dataUri, targetIndex);
    });
  }

  // Fallback if Wi-Fi / upload fails
  function saveLocalFallback(payload, dataUri, targetIndex) {
    payload.failedAttempts = (payload.failedAttempts || 0) + 1;
    if (!fallbackQueue.some(item => item.visitKey === payload.visitKey && item.dartIndex === payload.dartIndex)) {
      fallbackQueue.push(payload);
      saveFallbackQueue(fallbackQueue);
    }
    if (fallbackNotice) fallbackNotice.style.display = "block";

    if (payload.failedAttempts >= 3) {
      try {
        const a = document.createElement("a");
        a.href = dataUri;
        a.download = `fallback_${payload.timestamp}_${activeVisitKey}_d${targetIndex}.jpg`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } catch (e) {}
    }

    updateStatus(`💾 Upload queued offline (Dart ${targetIndex}/3)`, "error");
    setTimeout(() => {
      if (dartCount < 3) updateStatus(`🟢 Armed (Dart ${dartCount + 1}/3)`, "ready");
      else updateStatus(`🎯 All 3 Darts Captured`, "ready");
    }, 2500);
  }

  async function flushOfflineFallbacks() {
    if (!fallbackQueue.length) return;
    const base = (sync && sync.serverBase) || "";
    const remaining = [];
    for (const item of fallbackQueue) {
      try {
        const r = await fetch(`${base}/api/capture`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(item)
        });
        if (!r.ok) remaining.push(item);
      } catch (e) {
        remaining.push(item);
      }
    }
    fallbackQueue.length = 0;
    fallbackQueue.push(...remaining);
    saveFallbackQueue(fallbackQueue);
    if (fallbackNotice) {
      fallbackNotice.style.display = fallbackQueue.length > 0 ? "block" : "none";
    }
  }

  setInterval(flushOfflineFallbacks, 8000);

  // Sync listener: listen to match state changes to auto-update visit key
  function onGameState(state) {
    if (!state || !state.id) return;
    const newMatchId = state.id;
    const newLeg = state.currentLegIndex || 1;
    const newVisitNum = state.currentVisitNumber || 1;
    const newKey = state.activeVisitKey || `${newMatchId}_L${newLeg}_V${newVisitNum}`;

    if (state.isFinished) {
      visitDisarmed = true;
      renderThumbnails();
      updateStatus(`🏆 Match Finished (${state.winner})`, "ready");
      return;
    }

    if (newKey !== activeVisitKey) {
      previousVisitKey = activeVisitKey;
      activeVisitKey = newKey;
      currentMatchId = newMatchId;
      currentLegIndex = newLeg;
      currentVisitNumber = newVisitNum;
      // New visit started on keypad -> auto-reset camera dart count
      resetVisit();
    }
    updateVisitDisplay();
  }

  // UI button listeners
  function initUIListeners() {
    // Manual snap button
    const btnManualSnap = document.getElementById("cam-btn-manual-snap");
    if (btnManualSnap) {
      btnManualSnap.addEventListener("click", () => {
        if (dartCount < 3) {
          captureAndUploadDart(dartCount + 1);
        } else {
          alert("All 3 darts captured for this visit. Clear or reset turn to snap more.");
        }
      });
    }

    // Reset turn button
    const btnResetTurn = document.getElementById("cam-btn-reset-turn");
    if (btnResetTurn) {
      btnResetTurn.addEventListener("click", () => {
        resetVisit();
        const base = (sync && sync.serverBase) || "";
        fetch(`${base}/api/camera/reset`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ visitKey: activeVisitKey })
        }).catch(() => {});
      });
    }

    // Individual delete buttons on thumbnails
    for (let i = 1; i <= 3; i++) {
      const btnDel = document.getElementById(`cam-del-${i}`);
      if (btnDel) {
        btnDel.addEventListener("click", (e) => {
          e.stopPropagation();
          capturedThumbs[i - 1] = null;
          visitDisarmed = false;
          // Shift remaining or decrement dartCount
          if (dartCount >= i) dartCount = i - 1;
          renderThumbnails();
          updateStatus(`Discarded Dart ${i}`, "ready");
          const base = (sync && sync.serverBase) || "";
          fetch(`${base}/api/camera/reset`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ visitKey: activeVisitKey, dartIndex: i })
          }).catch(() => {});
        });
      }
    }

    // Settings toggle and sliders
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
      sliderSens.value = (minMotionThreshold * 100).toFixed(2);
      valSens.textContent = `${(minMotionThreshold * 100).toFixed(2)}%`;
      sliderSens.addEventListener("input", (e) => {
        minMotionThreshold = parseFloat(e.target.value) / 100;
        localStorage.setItem("cam_v2_move_sens", String(minMotionThreshold));
        valSens.textContent = `${parseFloat(e.target.value).toFixed(2)}%`;
      });
    }

    const sliderCircleSens = document.getElementById("slider-circle-sens");
    const valCircleSens = document.getElementById("val-circle-sens");
    if (sliderCircleSens && valCircleSens) {
      sliderCircleSens.value = (minCircleThreshold * 100).toFixed(2);
      valCircleSens.textContent = `${(minCircleThreshold * 100).toFixed(2)}%`;
      sliderCircleSens.addEventListener("input", (e) => {
        minCircleThreshold = parseFloat(e.target.value) / 100;
        localStorage.setItem("cam_v2_circle_sens", String(minCircleThreshold));
        valCircleSens.textContent = `${parseFloat(e.target.value).toFixed(2)}%`;
      });
    }

    const sliderPixel = document.getElementById("slider-pixel-thresh");
    const valPixel = document.getElementById("val-pixel-thresh");
    if (sliderPixel && valPixel) {
      sliderPixel.value = String(pixelDiffThreshold);
      valPixel.textContent = String(pixelDiffThreshold);
      sliderPixel.addEventListener("input", (e) => {
        pixelDiffThreshold = parseInt(e.target.value, 10);
        localStorage.setItem("cam_v2_pixel_thresh", String(pixelDiffThreshold));
        valPixel.textContent = String(pixelDiffThreshold);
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

    const sliderRet = document.getElementById("slider-retrieval-cutoff");
    const valRet = document.getElementById("val-retrieval-cutoff");
    if (sliderRet && valRet) {
      const retPct = Math.round(retrievalCutoff * 100);
      sliderRet.value = String(retPct);
      valRet.textContent = `${retPct}%`;
      if (retLabel) retLabel.textContent = String(retPct);
      sliderRet.addEventListener("input", (e) => {
        retrievalCutoff = parseFloat(e.target.value) / 100;
        localStorage.setItem("cam_v2_ret_cutoff", String(retrievalCutoff));
        valRet.textContent = `${e.target.value}%`;
        if (retLabel) retLabel.textContent = e.target.value;
      });
    }

    const sliderSettle = document.getElementById("slider-settle-delay");
    const valSettle = document.getElementById("val-settle-delay");
    if (sliderSettle && valSettle) {
      sliderSettle.value = String(settleDelayMs);
      valSettle.textContent = `${settleDelayMs}ms`;
      sliderSettle.addEventListener("input", (e) => {
        settleDelayMs = parseInt(e.target.value, 10);
        localStorage.setItem("cam_v2_settle_ms", String(settleDelayMs));
        valSettle.textContent = `${settleDelayMs}ms`;
      });
    }

    // Fallback retry button
    const btnRetryFallbacks = document.getElementById("cam-btn-retry-fallbacks");
    if (btnRetryFallbacks) {
      btnRetryFallbacks.addEventListener("click", async () => {
        if (fallbackQueue.length === 0) return;
        btnRetryFallbacks.textContent = "Uploading...";
        await flushOfflineFallbacks();
        if (fallbackQueue.length === 0) {
          alert("All queued offline photos uploaded successfully!");
        } else {
          alert(`${fallbackQueue.length} photos still could not be uploaded.`);
          btnRetryFallbacks.textContent = `Retry Upload (${fallbackQueue.length})`;
        }
      });
    }
  }

  initUIListeners();
  sync.onState(onGameState);
  sync.onCamera((payload) => {
    if (!payload) return;
    if (payload.reset) {
      resetVisit(true);
      return;
    }
    if (payload.committed && (payload.visitKey === activeVisitKey || payload.visitKey === previousVisitKey)) {
      const n = (payload.savedFiles && payload.savedFiles.length) || 0;
      updateStatus(`💾 Saved ${n} photo(s) with stats!`, "ready");
      return;
    }
    if (payload.visitKey === activeVisitKey && Array.isArray(payload.thumbs)) {
      for (let i = 0; i < 3; i++) capturedThumbs[i] = payload.thumbs[i] || null;
      if (typeof payload.capturedDarts === "number") dartCount = payload.capturedDarts;
      if (dartCount < 3 && !payload.visitEndedEarly) visitDisarmed = false;
      renderThumbnails();
    }
    if (payload.visitEndedEarly && payload.visitKey === activeVisitKey) {
      visitDisarmed = true;
      const d = payload.dartsCount || dartCount;
      for (let i = d; i < 3; i++) capturedThumbs[i] = null;
      if (dartCount > d) dartCount = d;
      renderThumbnails();
      if (payload.bust) {
        updateStatus(`💥 Bust (${d}d) — Pull Darts`, "retrieval");
      } else if (payload.legWon) {
        updateStatus(`🎯 Checkout (${d}d) — Pull Darts`, "ready");
      }
    }
  });
  sync.request();
  startCamera();
};
