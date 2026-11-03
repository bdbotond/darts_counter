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

  // Motion detection settings & state
  let minMotionThreshold = 0.0015;  // 0.15% of pixels changed
  let retrievalCutoff = 0.10;       // >10% changed = human hand/body pulling darts out
  let settleDelayMs = 350;          // Time motionless before taking photo
  let pixelDiffThreshold = 22;      // 0-255 grayscale diff threshold

  let dartCount = 0;
  let visitDisarmed = false;
  const capturedThumbs = [null, null, null];
  const fallbackQueue = [];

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
  const statusBadge = document.getElementById("cam-status-badge");
  const visitKeyBadge = document.getElementById("cam-visit-key-badge");
  const fallbackNotice = document.getElementById("cam-fallback-notice");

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

  // Frame difference calculation (inside circle only)
  function computeDifference(currentData, previousData) {
    updateMask();
    let diffPixels = 0;
    const curr = currentData.data;
    const prev = previousData.data;

    for (let i = 0, p = 0; i < curr.length; i += 4, p++) {
      if (mask && !mask[p]) continue;
      // Grayscale luminance
      const g1 = (curr[i] * 299 + curr[i + 1] * 587 + curr[i + 2] * 114) / 1000;
      const g2 = (prev[i] * 299 + prev[i + 1] * 587 + prev[i + 2] * 114) / 1000;
      if (Math.abs(g1 - g2) > pixelDiffThreshold) {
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

    procCtx.drawImage(video, 0, 0, procW, procH);
    const currentFrameData = procCtx.getImageData(0, 0, procW, procH);

    if (!prevFrameData) {
      prevFrameData = currentFrameData;
      refFrameData = currentFrameData;
      animFrameId = requestAnimationFrame(processFrame);
      return;
    }

    const motionRatio = computeDifference(currentFrameData, prevFrameData);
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

    const now = performance.now();

    // State machine
    if (detectState === "IDLE") {
      if (motionRatio >= minMotionThreshold) {
        detectState = "IN_MOTION";
        motionStartTime = now;
        peakMotion = motionRatio;
        isRetrievalEvent = (motionRatio >= retrievalCutoff);
        updateStatus("🟡 Dart Incoming / Motion...", "motion");
      }
    } else if (detectState === "IN_MOTION") {
      if (motionRatio > peakMotion) peakMotion = motionRatio;
      if (motionRatio >= retrievalCutoff) isRetrievalEvent = true;

      // When motion drops below threshold, start settling timer
      if (motionRatio < minMotionThreshold) {
        detectState = "SETTLING";
        settleStartTime = now;
        updateStatus("⏳ Frame Settling...", "settling");
      }
    } else if (detectState === "SETTLING") {
      // If motion kicks back up, return to IN_MOTION
      if (motionRatio >= minMotionThreshold) {
        detectState = "IN_MOTION";
        if (motionRatio > peakMotion) peakMotion = motionRatio;
        if (motionRatio >= retrievalCutoff) isRetrievalEvent = true;
      } else if (now - settleStartTime >= settleDelayMs) {
        // Settled!
        handleSettledMotion();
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
  function handleSettledMotion() {
    // Check if event was a retrieval (large motion like pulling out darts)
    if (isRetrievalEvent || peakMotion >= retrievalCutoff) {
      updateStatus("🚶 Retrieval Ignored — Board Cleared", "retrieval");
      refFrameData = procCtx.getImageData(0, 0, procW, procH);
      // Do NOT call /api/camera/reset here so unsubmitted server-side staged photos
      // remain intact if the player pulls their darts out before typing the score!
      resetVisit(true);
      setTimeout(() => {
        if (!visitDisarmed) {
          updateStatus("🟢 Armed (Dart 1/3)", "ready");
        }
      }, 1500);
      return;
    }

    // Localized dart impact
    if (!visitDisarmed && dartCount < 3) {
      captureAndUploadDart(dartCount + 1);
    }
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
    capturedThumbs[targetIndex - 1] = dataUri;
    renderThumbnails();

    updateStatus(`📸 Captured Dart ${targetIndex}/3! Uploading...`, "capture");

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
        updateStatus(`✓ Dart ${targetIndex}/3 Uploaded to PC!`, "ready");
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
    fallbackQueue.push(payload);
    if (fallbackNotice) fallbackNotice.style.display = "block";

    // Trigger local download fallback on phone
    try {
      const a = document.createElement("a");
      a.href = dataUri;
      a.download = `fallback_${payload.timestamp}_${activeVisitKey}_d${targetIndex}.jpg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (e) {}

    updateStatus(`💾 Upload failed - Saved to phone! (Dart ${targetIndex}/3)`, "error");
    setTimeout(() => {
      if (dartCount < 3) updateStatus(`🟢 Armed (Dart ${dartCount + 1}/3)`, "ready");
      else updateStatus(`🎯 All 3 Darts Captured`, "ready");
    }, 2500);
  }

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
          // Shift remaining or decrement dartCount
          if (dartCount >= i) dartCount = i - 1;
          renderThumbnails();
          updateStatus(`Discarded Dart ${i}`, "ready");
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
      sliderSens.addEventListener("input", (e) => {
        minMotionThreshold = parseFloat(e.target.value) / 100;
        valSens.textContent = `${e.target.value}%`;
      });
    }

    const sliderRet = document.getElementById("slider-retrieval-cutoff");
    const valRet = document.getElementById("val-retrieval-cutoff");
    if (sliderRet && valRet) {
      sliderRet.addEventListener("input", (e) => {
        retrievalCutoff = parseFloat(e.target.value) / 100;
        valRet.textContent = `${e.target.value}%`;
      });
    }

    const sliderSettle = document.getElementById("slider-settle-delay");
    const valSettle = document.getElementById("val-settle-delay");
    if (sliderSettle && valSettle) {
      sliderSettle.addEventListener("input", (e) => {
        settleDelayMs = parseInt(e.target.value, 10);
        valSettle.textContent = `${settleDelayMs}ms`;
      });
    }

    // Fallback retry button
    const btnRetryFallbacks = document.getElementById("cam-btn-retry-fallbacks");
    if (btnRetryFallbacks) {
      btnRetryFallbacks.addEventListener("click", async () => {
        if (fallbackQueue.length === 0) return;
        btnRetryFallbacks.textContent = "Uploading...";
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
        if (fallbackQueue.length === 0) {
          if (fallbackNotice) fallbackNotice.style.display = "none";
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
