// Spectator second-screen display controller
window.App = window.App || {};

App.initSpectator = function() {
  document.getElementById("main-app-container").style.display = "none";
  const spScreen = document.getElementById("spectator-screen");
  spScreen.style.display = "flex";

  const sync = new SyncHub(false);
  App.sync = sync;
  const waiting = document.getElementById("waiting-screen");
  const board = document.getElementById("spectator-scoreboard-main");

  const animToggleBtn = document.getElementById("btn-toggle-bust-anim");
  let bustAnimEnabled = localStorage.getItem("darts_bust_anim_enabled") !== "false";

  const updateAnimToggleUI = () => {
    if (!animToggleBtn) return;
    if (bustAnimEnabled) {
      animToggleBtn.textContent = "🎬 Animation: ON";
      animToggleBtn.classList.remove("anim-disabled");
    } else {
      animToggleBtn.textContent = "🎬 Animation: OFF";
      animToggleBtn.classList.add("anim-disabled");
    }
  };
  updateAnimToggleUI();

  if (animToggleBtn) {
    animToggleBtn.addEventListener("click", () => {
      bustAnimEnabled = !bustAnimEnabled;
      localStorage.setItem("darts_bust_anim_enabled", bustAnimEnabled ? "true" : "false");
      updateAnimToggleUI();
    });
  }

  const triggerBustAnimation = (playerIndex) => {
    if (!bustAnimEnabled) return;
    const boxId = playerIndex === 1 ? "sp-p2-box" : "sp-p1-box";
    const box = document.getElementById(boxId);
    if (!box) return;

    const oldStage = box.querySelector(".bust-anim-stage");
    if (oldStage) oldStage.remove();
    box.classList.remove("bust-box-shake");

    const stage = document.createElement("div");
    stage.className = "bust-anim-stage";

    const dustCluster = document.createElement("div");
    dustCluster.className = "bust-dust-cluster";
    ["p1", "p2", "p3", "p4", "p5", "p6", "p7"].forEach(pClass => {
      const puff = document.createElement("div");
      puff.className = `bust-dust-puff ${pClass}`;
      dustCluster.appendChild(puff);
    });

    const img = document.createElement("img");
    img.src = "bust.png";
    img.alt = "Bust Statue";
    img.className = "bust-statue";

    const banner = document.createElement("div");
    banner.className = "bust-title-banner";
    banner.textContent = "BUST!";

    stage.appendChild(dustCluster);
    stage.appendChild(img);
    stage.appendChild(banner);
    box.appendChild(stage);

    setTimeout(() => {
      box.classList.add("bust-box-shake");
      setTimeout(() => box.classList.remove("bust-box-shake"), 450);
    }, 340);

    setTimeout(() => {
      if (stage && stage.parentNode) stage.remove();
    }, 2500);
  };
  App.triggerBustAnimation = triggerBustAnimation;

  let lastSeenVisitKey = null;
  let initialized = false;

  sync.onState((state) => {
    const bullBanner = document.getElementById("sp-bulloff-banner");
    if (!state || !state.id || state.active === false) {
      App.currentVisitKey = "";
      if (App.updateCameraBadge) App.updateCameraBadge(null);
      waiting.style.display = "flex";
      board.style.display = "none";
      if (bullBanner) bullBanner.style.display = "none";
      lastSeenVisitKey = null;
      initialized = false;
      return;
    }
    App.currentVisitKey = state.activeVisitKey || `${state.id}_L${state.currentLegIndex || 1}_V${state.currentVisitNumber || 1}`;
    waiting.style.display = "none";
    board.style.display = "grid";

    const currentVisitKey = state.lastVisit ? (state.lastVisit.id || `${state.id}_${state.historyLength || 0}`) : null;
    if (!initialized) {
      initialized = true;
      lastSeenVisitKey = currentVisitKey;
    } else if (currentVisitKey && currentVisitKey !== lastSeenVisitKey) {
      lastSeenVisitKey = currentVisitKey;
      if (state.lastVisit && state.lastVisit.bust) {
        triggerBustAnimation(state.lastVisit.playerIndex);
      }
    }

    document.getElementById("sp-p1-name").textContent = state.player1;
    document.getElementById("sp-p2-name").textContent = state.player2;
    document.getElementById("sp-p1-legs").textContent = `${state.legsP1} / ${state.legsToWin}`;
    document.getElementById("sp-p2-legs").textContent = `${state.legsP2} / ${state.legsToWin}`;
    document.getElementById("sp-p1-score").textContent = state.scores[0];
    document.getElementById("sp-p2-score").textContent = state.scores[1];

    document.getElementById("sp-p1-checkout").textContent = state.p1Checkout ? `🎯 ${state.p1Checkout}` : "";
    document.getElementById("sp-p2-checkout").textContent = state.p2Checkout ? `🎯 ${state.p2Checkout}` : "";

    document.getElementById("sp-p1-avg").textContent = state.p1Stats ? state.p1Stats.threeDartAvg : "0.00";
    document.getElementById("sp-p2-avg").textContent = state.p2Stats ? state.p2Stats.threeDartAvg : "0.00";

    document.getElementById("sp-p1-last").textContent = state.p1LastVisit ? (state.p1LastVisit.bust ? "BUST" : state.p1LastVisit.score) : "-";
    document.getElementById("sp-p2-last").textContent = state.p2LastVisit ? (state.p2LastVisit.bust ? "BUST" : state.p2LastVisit.score) : "-";

    if (bullBanner) {
      if (state.bullOffAfterRounds > 0 && !state.isFinished) {
        const rem = typeof state.roundsRemaining === "number"
          ? state.roundsRemaining
          : Math.max(0, state.bullOffAfterRounds - Math.max(0, (state.currentRound || 1) - 1));
        bullBanner.style.display = "inline-flex";
        if (state.isBullOffDue || rem <= 0) {
          bullBanner.textContent = "🎯 BULL-OFF DECIDING LEG";
          bullBanner.classList.add("urgent");
        } else {
          bullBanner.textContent = `🎯 ${rem} ${rem === 1 ? "round" : "rounds"} left before Bull-off`;
          bullBanner.classList.toggle("urgent", rem <= 2);
        }
      } else {
        bullBanner.style.display = "none";
        bullBanner.classList.remove("urgent");
      }
    }

    if (state.isBullOffDue) {
      document.getElementById("sp-p1-checkout").textContent = "🎯 BULL-OFF DECIDING LEG";
      document.getElementById("sp-p2-checkout").textContent = "🎯 BULL-OFF DECIDING LEG";
    }

    if (App.renderVisitHistory) {
      App.renderVisitHistory(document.getElementById("sp-p1-hist"), state.p1Visits);
      App.renderVisitHistory(document.getElementById("sp-p2-hist"), state.p2Visits);
    }

    const b1 = document.getElementById("sp-p1-box");
    const b2 = document.getElementById("sp-p2-box");
    if (state.currentTurn === 0) {
      b1.classList.add("active-turn"); b2.classList.remove("active-turn");
    } else {
      b2.classList.add("active-turn"); b1.classList.remove("active-turn");
    }
  });

  sync.onCamera((payload) => {
    if (App.updateCameraBadge) App.updateCameraBadge(payload);
  });
  sync.request();

  // Load phone connect QR onto spectator waiting screen
  const loadSpectatorQr = (base, data) => {
    const urls = data.urls || [];
    if (urls.length > 0) {
      const qrBox = document.getElementById("sp-waiting-qr-box");
      const qrImg = document.getElementById("sp-waiting-qr-img");
      const hint = document.getElementById("sp-waiting-url-hint");
      if (qrBox && qrImg) {
        qrImg.src = `${base}/api/qr?data=${encodeURIComponent(urls[0])}`;
        qrBox.style.display = "block";
      }
      if (hint) {
        hint.textContent = `📱 Scan or visit: ${urls[0]}`;
      }
    }
  };

  if (window.SyncHub && typeof window.SyncHub.discoverServer === "function") {
    window.SyncHub.discoverServer().then(base => {
      if (base !== null && window.SyncHub._serverInfo) {
        loadSpectatorQr(base, window.SyncHub._serverInfo);
      }
    }).catch(() => {});
  }

  document.getElementById("btn-toggle-fullscreen").addEventListener("click", () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    else document.exitFullscreen().catch(() => {});
  });
};
