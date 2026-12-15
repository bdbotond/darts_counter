// Match scoring UI controller
window.App = window.App || {};

App.renderVisitHistory = function(el, visits) {
  if (!el) return;
  el.innerHTML = "";
  if (!Array.isArray(visits) || visits.length === 0) return;

  const frag = document.createDocumentFragment();
  const lastIdx = visits.length - 1;
  visits.forEach((v, idx) => {
    const item = document.createElement("div");
    const cls = ["hist-item"];
    if (v.bust) cls.push("bust");
    else if (v.score === 180) cls.push("max");
    else if (v.score >= 100) cls.push("hot");
    if (idx === lastIdx) cls.push("latest");
    item.className = cls.join(" ");

    const scoreSpan = document.createElement("span");
    scoreSpan.className = "hist-score";
    scoreSpan.textContent = v.bust ? "BUST" : String(v.score);

    const leftSpan = document.createElement("span");
    leftSpan.className = "hist-left";
    leftSpan.textContent = `→ ${v.left}`;

    item.appendChild(scoreSpan);
    item.appendChild(leftSpan);
    frag.appendChild(item);
  });
  el.appendChild(frag);
};

App.renderScorer = function() {
  const match = App.activeMatch;
  if (!match) return;
  const state = match.getStatePayload();

  const p1Box = document.getElementById("scorer-p1-box");
  document.getElementById("scorer-p1-name").textContent = state.player1;
  document.getElementById("scorer-p1-legs").textContent = state.legsP1;
  document.getElementById("scorer-legs-target-p1").textContent = state.legsToWin;
  document.getElementById("scorer-p1-score").textContent = state.scores[0];
  document.getElementById("scorer-p1-checkout").textContent = state.p1Checkout ? `🎯 ${state.p1Checkout}` : "";
  document.getElementById("scorer-p1-avg").textContent = state.p1Stats.threeDartAvg;
  document.getElementById("scorer-p1-darts").textContent = state.p1Stats.totalDarts;
  document.getElementById("scorer-p1-dbl").textContent = `${state.p1Stats.checkoutPct}%`;

  const p2Box = document.getElementById("scorer-p2-box");
  document.getElementById("scorer-p2-name").textContent = state.player2;
  document.getElementById("scorer-p2-legs").textContent = state.legsP2;
  document.getElementById("scorer-legs-target-p2").textContent = state.legsToWin;
  document.getElementById("scorer-p2-score").textContent = state.scores[1];
  document.getElementById("scorer-p2-checkout").textContent = state.p2Checkout ? `🎯 ${state.p2Checkout}` : "";
  document.getElementById("scorer-p2-avg").textContent = state.p2Stats.threeDartAvg;
  document.getElementById("scorer-p2-darts").textContent = state.p2Stats.totalDarts;
  document.getElementById("scorer-p2-dbl").textContent = `${state.p2Stats.checkoutPct}%`;

  if (state.currentTurn === 0) {
    p1Box.classList.add("active-turn"); p2Box.classList.remove("active-turn");
  } else {
    p2Box.classList.add("active-turn"); p1Box.classList.remove("active-turn");
  }

  const roundBadge = document.getElementById("scorer-round-badge");
  if (roundBadge) {
    const curR = state.currentRound;
    if (match.bullOffAfterRounds > 0) {
      roundBadge.textContent = `Round ${curR}/${match.bullOffAfterRounds}`;
    } else {
      roundBadge.textContent = `Round ${curR}`;
    }
  }

  if (state.isBullOffDue) {
    App.openBullOffModal();
  }

  const activeScore = state.scores[state.currentTurn];
  const doublePrompt = document.getElementById("numeric-double-prompt");
  if (activeScore <= 180) {
    doublePrompt.style.display = "flex";
    const canFinish = isFinishPossible(activeScore, match.doubleOut);
    const showDblBtns = Boolean(canFinish && match.trackDoubles && match.doubleOut);
    const lbl = doublePrompt.querySelector(".double-prompt-label");
    const btns = doublePrompt.querySelector(".double-prompt-buttons");
    if (lbl) lbl.style.display = showDblBtns ? "" : "none";
    if (btns) btns.style.display = showDblBtns ? "flex" : "none";
  } else {
    doublePrompt.style.display = "none";
  }

  App.renderVisitHistory(document.getElementById("scorer-p1-hist"), state.p1Visits);
  App.renderVisitHistory(document.getElementById("scorer-p2-hist"), state.p2Visits);

  if (App.sync) App.sync.broadcast(state);
  if (state.isFinished) App.handleMatchFinish(state);
};

App.handleMatchFinish = function(state) {
  const esc = App.escapeHtml || (s => s);
  const modal = document.getElementById("modal-match-finish");
  document.getElementById("modal-winner-name").textContent = `Winner: ${state.winner}`;
  document.getElementById("modal-match-score-summary").textContent = `${state.player1} ${state.legsP1} - ${state.legsP2} ${state.player2}`;
  document.getElementById("modal-match-stats-details").innerHTML = `
    <div style="display:flex; justify-content:space-between; margin-bottom:0.5rem;">
      <strong>${esc(state.player1)}</strong>
      <span>3-Dart Avg: <strong>${state.p1Stats.threeDartAvg}</strong> | Dbl: <strong>${state.p1Stats.checkoutPct}%</strong> (${state.p1Stats.doubleHits}/${state.p1Stats.doubleAttempts})</span>
    </div>
    <div style="display:flex; justify-content:space-between;">
      <strong>${esc(state.player2)}</strong>
      <span>3-Dart Avg: <strong>${state.p2Stats.threeDartAvg}</strong> | Dbl: <strong>${state.p2Stats.checkoutPct}%</strong> (${state.p2Stats.doubleHits}/${state.p2Stats.doubleAttempts})</span>
    </div>
  `;
  modal.style.display = "flex";
};

App.lastCameraCapturedDarts = 0;

App.openCamLightbox = function(srcUri) {
  if (!srcUri) return;
  const modal = document.getElementById("modal-cam-lightbox");
  const img = document.getElementById("cam-lightbox-img");
  if (modal && img) {
    img.src = srcUri;
    modal.style.display = "flex";
  }
};

App.discardStagedDart = function(dartIndex) {
  const base = (App.sync && App.sync.serverBase) || "";
  const vk = (App.activeMatch && App.activeMatch.getActiveVisitKey)
    ? App.activeMatch.getActiveVisitKey()
    : (App.lastCameraVisitKey || "");
  fetch(`${base}/api/camera/reset`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(dartIndex ? { visitKey: vk, dartIndex } : { visitKey: vk })
  }).catch(() => {});
};

App.renderCameraThumbStrip = function(prefix, thumbs, allowDelete) {
  const strip = document.getElementById(`${prefix}-camera-strip`);
  if (!strip) return;
  const list = Array.isArray(thumbs) ? thumbs : [null, null, null];
  const base = (App.sync && App.sync.serverBase) || "";
  const hasAny = list.some(Boolean);
  strip.style.display = hasAny ? "block" : "none";
  for (let i = 1; i <= 3; i++) {
    const slot = document.getElementById(`${prefix}-cam-slot-${i}`);
    const img = document.getElementById(`${prefix}-cam-img-${i}`);
    const del = document.getElementById(`${prefix}-cam-del-${i}`);
    const rawUri = list[i - 1] || null;
    const uri = rawUri && rawUri.startsWith("/") ? `${base}${rawUri}` : rawUri;
    if (img) {
      if (uri) {
        img.src = uri;
        img.style.display = "block";
        img.onclick = () => App.openCamLightbox(uri);
        if (slot) slot.classList.add("has-img");
        if (del && allowDelete) {
          del.style.display = "block";
          del.onclick = (e) => { e.stopPropagation(); App.discardStagedDart(i); };
        }
      } else {
        img.src = "";
        img.style.display = "none";
        img.onclick = null;
        if (slot) slot.classList.remove("has-img");
        if (del) del.style.display = "none";
      }
    }
  }
};

App.updateCameraBadge = function(data) {
  if (data && data.visitEndedEarly) return;
  const expectedVk = (App.activeMatch && App.activeMatch.getActiveVisitKey)
    ? App.activeMatch.getActiveVisitKey()
    : (App.currentVisitKey || "");
  if (expectedVk && data && data.visitKey && !data.committed && !data.reset) {
    if (data.visitKey !== expectedVk) return;
  }
  if (data && data.visitKey) App.lastCameraVisitKey = data.visitKey;
  const badge = document.getElementById("scorer-camera-badge");
  const remBadge = document.getElementById("rem-camera-badge");
  const count = (data && typeof data.capturedDarts === "number") ? data.capturedDarts : 0;
  const thumbs = (data && Array.isArray(data.thumbs)) ? data.thumbs : [null, null, null];
  App.lastCameraCapturedDarts = count;
  const text = `📷 Cam: ${count}/3`;
  if (badge) {
    badge.textContent = text;
    if (count > 0) {
      badge.style.color = "var(--accent-gold)";
      badge.style.borderColor = "var(--accent-gold)";
    } else {
      badge.style.color = "";
      badge.style.borderColor = "";
    }
  }
  if (remBadge) {
    remBadge.textContent = text;
    if (count > 0) {
      remBadge.style.color = "var(--accent-gold)";
      remBadge.style.borderColor = "var(--accent-gold)";
    } else {
      remBadge.style.color = "";
      remBadge.style.borderColor = "";
    }
  }
  App.renderCameraThumbStrip("scorer", thumbs, true);
  App.renderCameraThumbStrip("rem", thumbs, true);
  App.renderCameraThumbStrip("sp", thumbs, false);
};

App.initScorerUI = function() {
  document.getElementById("btn-finish-modal-ok").addEventListener("click", () => {
    document.getElementById("modal-match-finish").style.display = "none";
    if (App.currentTournamentMatch && App.activeTournament) {
      App.activeTournament.recordMatchResult(App.currentTournamentMatch.id, {
        winner: App.activeMatch.winner,
        legsP1: App.activeMatch.legsP1,
        legsP2: App.activeMatch.legsP2,
        p1Stats: App.activeMatch.getPlayerStats(0),
        p2Stats: App.activeMatch.getPlayerStats(1)
      });
      App.saveTournamentToStorage();
      App.currentTournamentMatch = null;
      const badge = document.getElementById("tournament-context-badge");
      if (badge) badge.style.display = "none";
      App.renderTournamentDashboard();
      App.showView("tourneyDash");
    } else {
      App.showView("home");
    }
  });

  document.getElementById("btn-open-second-screen").addEventListener("click", () => {
    const baseUrl = window.location.href.split("?")[0].split("#")[0];
    const secondScreenUrl = baseUrl + "?screen=display";
    const win = window.open(secondScreenUrl, "DartsScoreboard", "width=1280,height=720");
    if (win) {
      win.focus();
      setTimeout(() => {
        if (App.activeMatch && App.sync) App.sync.broadcast(App.activeMatch.getStatePayload());
      }, 500);
    }
  });

  document.getElementById("btn-exit-match").addEventListener("click", () => {
    if (App.activeMatch && App.activeMatch.isFinished) {
      if (App.currentTournamentMatch && App.activeTournament) {
        if (!App.activeTournament.matchStatsRegistry[App.currentTournamentMatch.id]) {
          App.activeTournament.recordMatchResult(App.currentTournamentMatch.id, {
            winner: App.activeMatch.winner,
            legsP1: App.activeMatch.legsP1,
            legsP2: App.activeMatch.legsP2,
            p1Stats: App.activeMatch.getPlayerStats(0),
            p2Stats: App.activeMatch.getPlayerStats(1)
          });
          App.saveTournamentToStorage();
        }
        App.currentTournamentMatch = null;
        const badge = document.getElementById("tournament-context-badge");
        if (badge) badge.style.display = "none";
        App.renderTournamentDashboard();
        App.showView("tourneyDash");
      } else {
        App.showView("home");
      }
      if (App.sync) App.sync.broadcast({ active: false });
      return;
    }
    if (confirm("Exit current match?")) {
      if (App.currentTournamentMatch && App.activeTournament) {
        App.currentTournamentMatch = null;
        const badge = document.getElementById("tournament-context-badge");
        if (badge) badge.style.display = "none";
        App.renderTournamentDashboard();
        App.showView("tourneyDash");
      } else {
        App.showView("home");
      }
      if (App.sync) App.sync.broadcast({ active: false });
    }
  });

  // Dataset commit retry queue (persisted in localStorage)

const PENDING_COMMITS_KEY = "darts_pending_dataset_commits";
let isFlushingCommits = false;

function getPendingCommits() {
  try {
    return JSON.parse(localStorage.getItem(PENDING_COMMITS_KEY) || "[]");
  } catch (e) {
    return [];
  }
}

function savePendingCommits(queue) {
  try {
    localStorage.setItem(PENDING_COMMITS_KEY, JSON.stringify(queue));
  } catch (e) {}
}

async function flushPendingCommits() {
  if (isFlushingCommits) return;
  if (!getPendingCommits().length) return;

  isFlushingCommits = true;
  const base = (App.sync && App.sync.serverBase) || "";

  while (true) {
    const queue = getPendingCommits();
    if (!queue.length) break;
    const item = queue[0];
    try {
      const res = await fetch(`${base}/api/dataset/commit_visit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(item)
      });
      if (!res.ok) {
        throw new Error(`Server status ${res.status}`);
      }
      savePendingCommits(getPendingCommits().filter(q => q.visitKey !== item.visitKey));
    } catch (err) {
      break;
    }
  }
  isFlushingCommits = false;
  if (getPendingCommits().length > 0) {
    setTimeout(flushPendingCommits, 5000);
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => flushPendingCommits());
  setTimeout(flushPendingCommits, 1000);
}

App.commitVisitToDataset = function(visitRecord, match) {
  if (!visitRecord || !match) return;
  const payload = {
    visitKey: visitRecord.visitKey,
    matchId: match.id,
    legIndex: visitRecord.legIndex || match.currentLegIndex,
    visitNumber: visitRecord.visitNumber || 1,
    player: visitRecord.playerIndex === 0 ? match.player1 : match.player2,
    score: visitRecord.score,
    enteredScore: typeof visitRecord.enteredScore === "number" ? visitRecord.enteredScore : visitRecord.score,
    dartsCount: visitRecord.dartsCount || 3,
    doubleAttempts: visitRecord.doubleAttempts || 0,
    doubleHit: visitRecord.doubleHit || 0,
    bust: Boolean(visitRecord.bust),
    legWon: Boolean(visitRecord.legWon),
    matchWon: Boolean(visitRecord.matchWon),
    dartBreakdown: visitRecord.dartBreakdown || null
  };
  App.lastCameraCapturedDarts = 0;

  const queue = getPendingCommits();
  if (!queue.some(q => q.visitKey === payload.visitKey)) {
    queue.push(payload);
    savePendingCommits(queue);
  }
  flushPendingCommits();
};

App.undoVisitFromDataset = function(visitKey) {
  if (!visitKey) return;
  const queue = getPendingCommits().filter(q => q.visitKey !== visitKey);
  savePendingCommits(queue);
  const base = (App.sync && App.sync.serverBase) || "";
  fetch(`${base}/api/dataset/undo_visit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ visitKey })
  }).catch(() => {});
};

  document.getElementById("btn-undo-turn").addEventListener("click", () => {
    if (App.activeMatch && App.activeMatch.undo()) {
      if (App.activeMatch.lastUndoneVisitKey) {
        App.undoVisitFromDataset(App.activeMatch.lastUndoneVisitKey);
      }
      const modalFinish = document.getElementById("modal-match-finish");
      if (modalFinish) modalFinish.style.display = "none";
      const modalBo = document.getElementById("modal-bull-off");
      if (modalBo) modalBo.style.display = "none";
      if (App.resetKeypad) App.resetKeypad();
      App.renderScorer();
    }
  });

  const p1Box = document.getElementById("scorer-p1-box");
  const p2Box = document.getElementById("scorer-p2-box");
  if (p1Box && p2Box) {
    p1Box.addEventListener("click", () => {
      if (App.activeMatch && App.activeMatch.setStartingPlayer(0)) {
        if (App.updateMatchInfoBadge) App.updateMatchInfoBadge(App.activeMatch);
        App.renderScorer();
      }
    });
    p2Box.addEventListener("click", () => {
      if (App.activeMatch && App.activeMatch.setStartingPlayer(1)) {
        if (App.updateMatchInfoBadge) App.updateMatchInfoBadge(App.activeMatch);
        App.renderScorer();
      }
    });
  }

  // --- Remote phone action handler ---
  if (App.sync) {
    App.sync.onCamera(App.updateCameraBadge);
    App.sync.onAction((action) => {
      if (!action || !App.activeMatch) return;
      if (action.type === "VISIT") {
        if (action.dartBreakdown && action.dartBreakdown.length > 0) {
          App.activeMatch.recordVisit({
            score: action.score,
            dartsCount: action.dartsCount,
            doubleAttempts: action.doubleAttempts,
            dartBreakdown: action.dartBreakdown,
            bust: action.bust
          });
          const lastVisit = App.activeMatch.history.length > 0 ? App.activeMatch.history[App.activeMatch.history.length - 1].visit : null;
          if (lastVisit && App.commitVisitToDataset) App.commitVisitToDataset(lastVisit, App.activeMatch);
          if (App.resetKeypad) App.resetKeypad();
          App.renderScorer();
        } else {
          const pIdx = App.activeMatch.currentTurn;
          const curScore = App.activeMatch.currentLeg.scores[pIdx];
          let isBust = Boolean(action.bust);
          const enteredVal = typeof action.enteredScore === "number" ? action.enteredScore : (action.score || 0);
          const remaining = curScore - enteredVal;
          if (!isBust && (remaining < 0 || (App.activeMatch.doubleOut && remaining === 1) || (App.activeMatch.doubleOut && remaining === 0 && !isFinishPossible(curScore, true)))) {
            isBust = true;
          }
          App.activeMatch.recordVisit({
            score: enteredVal,
            dartsCount: action.dartsCount || 3,
            doubleAttempts: action.doubleAttempts || 0,
            bust: isBust
          });
          const lastVisit = App.activeMatch.history.length > 0 ? App.activeMatch.history[App.activeMatch.history.length - 1].visit : null;
          if (lastVisit && App.commitVisitToDataset) App.commitVisitToDataset(lastVisit, App.activeMatch);
          const numInput = document.getElementById("input-numeric-score");
          if (numInput) numInput.value = "";
          App.renderScorer();
        }
      } else if (action.type === "UNDO") {
        if (App.activeMatch && App.activeMatch.undo()) {
          if (App.activeMatch.lastUndoneVisitKey && App.undoVisitFromDataset) {
            App.undoVisitFromDataset(App.activeMatch.lastUndoneVisitKey);
          }
          const modalFinish = document.getElementById("modal-match-finish");
          if (modalFinish) modalFinish.style.display = "none";
          const modalBo = document.getElementById("modal-bull-off");
          if (modalBo) modalBo.style.display = "none";
          if (App.resetKeypad) App.resetKeypad();
          App.renderScorer();
        }
      } else if (action.type === "SET_STARTER") {
        if (App.activeMatch.setStartingPlayer(action.playerIndex)) {
          if (App.updateMatchInfoBadge) App.updateMatchInfoBadge(App.activeMatch);
          App.renderScorer();
        }
      } else if (action.type === "BULL_OFF_THROW") {
        const pClass = action.player === "p1" ? ".bo-p1-btn" : ".bo-p2-btn";
        document.querySelectorAll(pClass).forEach(b => {
          if (parseInt(b.dataset.val, 10) === action.val) b.click();
        });
      } else if (action.type === "BULL_OFF_RESOLVE") {
        App.resolveBullOffWinner(action.winnerIndex, action.decideEntireMatch);
      } else if (action.type === "FINISH_OK") {
        const btnOk = document.getElementById("btn-finish-modal-ok");
        if (btnOk) btnOk.click();
      }
    });
  }

  const btnClearCam = document.getElementById("scorer-btn-clear-cam");
  if (btnClearCam) {
    btnClearCam.addEventListener("click", () => App.discardStagedDart(null));
  }

  // --- Connect Phone Modal ---
  const btnConnectPhone = document.getElementById("btn-open-connect-phone");
  if (btnConnectPhone && App.openConnectPhoneModal) {
    btnConnectPhone.addEventListener("click", App.openConnectPhoneModal);
  }
};
