// Spectator second-screen display controller
window.App = window.App || {};

App.initSpectator = function() {
  document.getElementById("main-app-container").style.display = "none";
  const spScreen = document.getElementById("spectator-screen");
  spScreen.style.display = "flex";

  const initialBoardId = App.getUrlBoardId ? App.getUrlBoardId() : null;
  const sync = new SyncHub(false, { mode: "board", boardId: initialBoardId });
  App.sync = sync;
  const waiting = document.getElementById("waiting-screen");
  const board = document.getElementById("spectator-scoreboard-main");
  const multiBoard = document.getElementById("spectator-scoreboard-multi");
  const boardBadge = document.getElementById("sp-board-badge");
  const finishBanner = document.getElementById("sp-finish-banner");

  let lastSeenVisitKey = null;
  let lastSeenMatchId = null;
  let lastSeenHistoryLength = 0;
  let initialized = false;
  let cachedServerBase = "";
  let cachedServerInfo = null;

  const loadSpectatorQr = (base, data, bid) => {
    const urls = (data && data.urls) || [];
    if (urls.length > 0) {
      const targetUrl = App.buildDeviceUrl ? App.buildDeviceUrl(urls[0], "remote", bid) : urls[0];
      const qrBox = document.getElementById("sp-waiting-qr-box");
      const qrImg = document.getElementById("sp-waiting-qr-img");
      const hint = document.getElementById("sp-waiting-url-hint");
      if (qrBox && qrImg) {
        qrImg.src = `${base}/api/qr?data=${encodeURIComponent(targetUrl)}`;
        qrBox.style.display = "block";
      }
      if (hint) {
        hint.textContent = `📱 Scan or visit: ${targetUrl}`;
      }
    }
  };

  let bustTimers = [];

  const clearBustAnimations = () => {
    bustTimers.forEach(t => clearTimeout(t));
    bustTimers = [];
    document.querySelectorAll(".bust-anim-stage").forEach(el => el.remove());
    ["sp-p1-box", "sp-p2-box"].forEach(id => {
      const boxEl = document.getElementById(id);
      if (boxEl) boxEl.classList.remove("bust-box-shake");
    });
    if (multiBoard) {
      multiBoard.querySelectorAll(".bust-box-shake").forEach(el => el.classList.remove("bust-box-shake"));
    }
  };

  const boardClient = App.initBoardClient(sync, {
    screen: "display",
    badgeEls: [document.getElementById("sp-btn-switch-board")],
    showOverviewLink: true,
    onBoardChange: (bid) => {
      clearBustAnimations();
      const bullBanner = document.getElementById("sp-bulloff-banner");
      if (bullBanner) bullBanner.style.display = "none";
      lastSeenVisitKey = null;
      lastSeenMatchId = null;
      lastSeenHistoryLength = 0;
      initialized = false;
      waiting.style.display = "flex";
      board.style.display = "none";
      if (multiBoard) {
        multiBoard.style.display = "none";
        multiBoard.dataset.renderKey = "";
      }
      if (App.updateCameraBadge) App.updateCameraBadge({ boardId: bid, capturedDarts: 0, thumbs: [null, null, null] });
      if (finishBanner) finishBanner.style.display = "none";
      if (boardBadge) boardBadge.textContent = `Board ${bid}`;
      if (cachedServerInfo) loadSpectatorQr(cachedServerBase, cachedServerInfo, bid);
    }
  });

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
    let box = null;
    if (multiBoard && multiBoard.style.display !== "none") {
      box = document.getElementById(`sp-multi-p-${playerIndex}`);
    }
    if (!box) {
      const boxId = playerIndex === 1 ? "sp-p2-box" : "sp-p1-box";
      box = document.getElementById(boxId);
    }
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

    bustTimers.push(setTimeout(() => {
      box.classList.add("bust-box-shake");
      bustTimers.push(setTimeout(() => box.classList.remove("bust-box-shake"), 450));
    }, 340));

    bustTimers.push(setTimeout(() => {
      if (stage && stage.parentNode) stage.remove();
    }, 2500));
  };
  App.triggerBustAnimation = triggerBustAnimation;

  sync.onState((state) => {
    const bullBanner = document.getElementById("sp-bulloff-banner");
    const curBid = boardClient ? boardClient.getBoardId() : "1";
    if (boardBadge) {
      boardBadge.textContent = (state && state.stageName)
        ? `Board ${curBid} • ${state.stageName}`
        : `Board ${curBid}`;
      boardBadge.style.display = "inline-flex";
    }
    if (!state || !state.id || state.active === false) {
      clearBustAnimations();
      App.currentVisitKey = "";
      if (App.updateCameraBadge) App.updateCameraBadge({ boardId: curBid, capturedDarts: 0, thumbs: [null, null, null] });
      waiting.style.display = "flex";
      board.style.display = "none";
      if (multiBoard) {
        multiBoard.style.display = "none";
        multiBoard.dataset.renderKey = "";
      }
      if (bullBanner) bullBanner.style.display = "none";
      if (finishBanner) finishBanner.style.display = "none";
      lastSeenVisitKey = null;
      lastSeenMatchId = null;
      lastSeenHistoryLength = 0;
      initialized = false;
      return;
    }
    if (lastSeenMatchId && lastSeenMatchId !== state.id) {
      clearBustAnimations();
      if (bullBanner) bullBanner.style.display = "none";
      initialized = false;
      lastSeenVisitKey = null;
      lastSeenHistoryLength = 0;
    }
    lastSeenMatchId = state.id;
    App.currentVisitKey = state.activeVisitKey || `${state.id}_L${state.currentLegIndex || 1}_V${state.currentVisitNumber || 1}`;
    waiting.style.display = "none";

    if (finishBanner) {
      if (state.isFinished) {
        finishBanner.textContent = `🏆 MATCH FINISHED — Winner: ${state.winner} (${App.formatMatchScoreSummary(state)})`;
        finishBanner.style.display = "inline-flex";
      } else {
        finishBanner.style.display = "none";
      }
    }

    const players = App.getMatchPlayers(state);
    const legs = App.getMatchLegs(state);
    const statsList = App.getMatchPlayerStats(state);
    const checkouts = Array.isArray(state.checkouts) ? state.checkouts : [state.p1Checkout, state.p2Checkout];
    const lastVisits = Array.isArray(state.lastVisits) ? state.lastVisits : [state.p1LastVisit, state.p2LastVisit];
    const recentVisits = Array.isArray(state.recentVisits) ? state.recentVisits : [state.p1Visits, state.p2Visits];

    if (players.length === 2) {
      board.style.display = "grid";
      if (multiBoard) multiBoard.style.display = "none";

      document.getElementById("sp-p1-name").textContent = players[0];
      document.getElementById("sp-p2-name").textContent = players[1];
      document.getElementById("sp-p1-legs").textContent = `${legs[0]} / ${state.legsToWin}`;
      document.getElementById("sp-p2-legs").textContent = `${legs[1]} / ${state.legsToWin}`;
      document.getElementById("sp-p1-score").textContent = state.scores[0];
      document.getElementById("sp-p2-score").textContent = state.scores[1];

      document.getElementById("sp-p1-checkout").textContent = state.isBullOffDue
        ? "🎯 BULL-OFF DECIDING LEG"
        : (checkouts[0] ? `🎯 ${checkouts[0]}` : "");
      document.getElementById("sp-p2-checkout").textContent = state.isBullOffDue
        ? "🎯 BULL-OFF DECIDING LEG"
        : (checkouts[1] ? `🎯 ${checkouts[1]}` : "");

      document.getElementById("sp-p1-avg").textContent = statsList[0] ? statsList[0].threeDartAvg : "0.00";
      document.getElementById("sp-p2-avg").textContent = statsList[1] ? statsList[1].threeDartAvg : "0.00";

      document.getElementById("sp-p1-last").textContent = lastVisits[0] ? (lastVisits[0].bust ? "BUST" : lastVisits[0].score) : "-";
      document.getElementById("sp-p2-last").textContent = lastVisits[1] ? (lastVisits[1].bust ? "BUST" : lastVisits[1].score) : "-";

      if (App.renderVisitHistory) {
        App.renderVisitHistory(document.getElementById("sp-p1-hist"), recentVisits[0]);
        App.renderVisitHistory(document.getElementById("sp-p2-hist"), recentVisits[1]);
      }

      const b1 = document.getElementById("sp-p1-box");
      const b2 = document.getElementById("sp-p2-box");
      if (state.currentTurn === 0) {
        b1.classList.add("active-turn"); b2.classList.remove("active-turn");
      } else {
        b2.classList.add("active-turn"); b1.classList.remove("active-turn");
      }
    } else if (multiBoard) {
      board.style.display = "none";
      multiBoard.style.display = "grid";
      multiBoard.dataset.playerCount = String(players.length);
      const rKey = `${state.id}:${players.length}`;
      if (multiBoard.dataset.renderKey !== rKey) {
        multiBoard.dataset.renderKey = rKey;
        multiBoard.innerHTML = "";
        const frag = document.createDocumentFragment();
        players.forEach((name, idx) => {
          const box = document.createElement("div");
          box.id = `sp-multi-p-${idx}`;
          box.className = "display-player-box display-multi-box";
          box.innerHTML = `
            <div class="display-player-head">
              <div id="sp-multi-name-${idx}" class="display-name"></div>
              <div class="display-legs-badge"><span id="sp-multi-legs-${idx}">0</span></div>
            </div>
            <div class="display-score-wrap">
              <div id="sp-multi-score-${idx}" class="display-score">501</div>
              <div id="sp-multi-checkout-${idx}" class="display-checkout"></div>
            </div>
            <div class="card-hist-strip sp-card-hist-strip" id="sp-multi-hist-${idx}"></div>
            <div class="display-stats-row">
              <div>3DA <strong id="sp-multi-avg-${idx}">0.00</strong></div>
              <div>Last <strong id="sp-multi-last-${idx}">-</strong></div>
            </div>
          `;
          frag.appendChild(box);
        });
        multiBoard.appendChild(frag);
      }

      players.forEach((name, idx) => {
        const box = document.getElementById(`sp-multi-p-${idx}`);
        if (box) box.classList.toggle("active-turn", state.currentTurn === idx);
        const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
        setTxt(`sp-multi-name-${idx}`, name);
        setTxt(`sp-multi-legs-${idx}`, `${legs[idx] ?? 0} / ${state.legsToWin}`);
        setTxt(`sp-multi-score-${idx}`, state.scores[idx]);
        setTxt(`sp-multi-checkout-${idx}`, state.isBullOffDue ? "🎯 BULL-OFF DECIDING LEG" : (checkouts[idx] ? `🎯 ${checkouts[idx]}` : ""));
        setTxt(`sp-multi-avg-${idx}`, statsList[idx] ? statsList[idx].threeDartAvg : "0.00");
        const lv = lastVisits[idx];
        setTxt(`sp-multi-last-${idx}`, lv ? (lv.bust ? "BUST" : lv.score) : "-");
        if (App.renderVisitHistory) {
          App.renderVisitHistory(document.getElementById(`sp-multi-hist-${idx}`), (recentVisits[idx] || []).slice(-5));
        }
      });
    }

    const currentVisitKey = state.lastVisit ? (state.lastVisit.id || `${state.id}_${state.historyLength || 0}`) : null;
    const curHistLen = state.historyLength || 0;
    if (!initialized) {
      initialized = true;
      lastSeenVisitKey = currentVisitKey;
      lastSeenHistoryLength = curHistLen;
    } else {
      if (currentVisitKey && currentVisitKey !== lastSeenVisitKey && curHistLen > lastSeenHistoryLength) {
        if (state.lastVisit && state.lastVisit.bust) {
          triggerBustAnimation(state.lastVisit.playerIndex);
        }
      }
      lastSeenVisitKey = currentVisitKey;
      lastSeenHistoryLength = curHistLen;
    }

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
  });

  sync.onCamera((payload) => {
    if (App.updateCameraBadge) App.updateCameraBadge(payload);
  });

  if (window.SyncHub && typeof window.SyncHub.discoverServer === "function") {
    window.SyncHub.discoverServer().then(base => {
      if (base !== null && window.SyncHub._serverInfo) {
        cachedServerBase = base;
        cachedServerInfo = window.SyncHub._serverInfo;
        loadSpectatorQr(base, window.SyncHub._serverInfo, boardClient ? boardClient.getBoardId() : "1");
      }
    }).catch(() => {});
  }

  document.getElementById("btn-toggle-fullscreen").addEventListener("click", () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    else document.exitFullscreen().catch(() => {});
  });
};
