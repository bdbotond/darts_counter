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

  if (App.renderInspectorScore) App.renderInspectorScore(state);
  if (App.sync) App.sync.broadcast(state);
  if (state.isFinished) App.handleMatchFinish(state);
};

App.renderMatchLinePlot = function(containerEl, matchData) {
  if (!containerEl) return;
  const esc = App.escapeHtml;
  const throwsAll = Array.isArray(matchData && matchData.throws) ? matchData.throws : [];
  const p1Name = (matchData && matchData.player1) || "Player 1";
  const p2Name = (matchData && matchData.player2) || "Player 2";
  const startingScore = (matchData && matchData.startingScore) || 501;

  if (throwsAll.length === 0) {
    containerEl.innerHTML = `<div class="lineplot-empty">No throw-by-throw data recorded for this match.</div>`;
    return;
  }

  const legNums = [...new Set(throwsAll.map(t => t.legIndex))].sort((a, b) => a - b);
  let selectedLeg = "all";

  function buildSvg(title, yMax, yTicks, seriesList, xMax, legDividers, isRemaining) {
    const W = 400, H = 210;
    const pad = { top: 24, right: 16, bottom: 28, left: 38 };
    const pw = W - pad.left - pad.right;
    const ph = H - pad.top - pad.bottom;
    const xScale = (x) => pad.left + (xMax <= 1 ? pw / 2 : ((x - 1) / (xMax - 1)) * pw);
    const yScale = (y) => pad.top + ph - (Math.max(0, Math.min(yMax, y)) / yMax) * ph;

    let grid = "";
    yTicks.forEach(yv => {
      const yy = yScale(yv).toFixed(1);
      grid += `<line x1="${pad.left}" y1="${yy}" x2="${W - pad.right}" y2="${yy}" stroke="rgba(255,255,255,0.09)" stroke-dasharray="3,3"/>`;
      grid += `<text x="${pad.left - 6}" y="${(Number(yy) + 3).toFixed(1)}" text-anchor="end" fill="#8b949e" font-size="9">${yv}</text>`;
    });

    const stepX = Math.max(1, Math.ceil(xMax / 8));
    for (let x = 1; x <= xMax; x += stepX) {
      const xx = xScale(x).toFixed(1);
      grid += `<text x="${xx}" y="${H - 8}" text-anchor="middle" fill="#8b949e" font-size="9">${x}</text>`;
    }

    let dividers = "";
    legDividers.forEach(d => {
      const xx = xScale(d.x).toFixed(1);
      dividers += `<line x1="${xx}" y1="${pad.top}" x2="${xx}" y2="${H - pad.bottom}" stroke="rgba(255,255,255,0.18)" stroke-dasharray="2,3"/>`;
      dividers += `<text x="${Number(xx) + 3}" y="${pad.top + 10}" fill="#8b949e" font-size="8">L${d.leg}</text>`;
    });

    let paths = "";
    seriesList.forEach(({ color, points }) => {
      // Group contiguous segments by legIndex so remaining-score lines break cleanly between legs
      const segments = [];
      let cur = [];
      let prevLeg = null;
      points.forEach(pt => {
        if (isRemaining && prevLeg !== null && pt.legIndex !== prevLeg && cur.length) {
          segments.push(cur);
          cur = [];
        }
        cur.push(pt);
        prevLeg = pt.legIndex;
      });
      if (cur.length) segments.push(cur);

      segments.forEach(seg => {
        if (seg.length > 1) {
          const ptsAttr = seg.map(pt => `${xScale(pt.x).toFixed(1)},${yScale(pt.y).toFixed(1)}`).join(" ");
          paths += `<polyline fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" points="${ptsAttr}"/>`;
        }
      });

      points.forEach(pt => {
        const cx = xScale(pt.x).toFixed(1);
        const cy = yScale(pt.y).toFixed(1);
        const detail = pt.detail ? ` (${pt.detail})` : "";
        const tip = `${pt.player} • L${pt.legIndex} T${pt.x}: ${pt.bust ? "BUST" : pt.score} pts, rem ${pt.left}${detail}`;
        if (pt.bust) {
          paths += `<text x="${cx}" y="${(Number(cy) + 3).toFixed(1)}" text-anchor="middle" fill="#f85149" font-size="10" font-weight="700">×<title>${esc(tip)}</title></text>`;
        } else {
          paths += `<circle cx="${cx}" cy="${cy}" r="3.2" fill="${color}" stroke="#0d1117" stroke-width="1"><title>${esc(tip)}</title></circle>`;
        }
      });
    });

    return `
      <div class="lineplot-card">
        <div class="lineplot-title">${esc(title)}</div>
        <svg viewBox="0 0 ${W} ${H}" class="lineplot-svg" role="img" aria-label="${esc(title)}">
          ${grid}
          ${dividers}
          <line x1="${pad.left}" y1="${pad.top}" x2="${pad.left}" y2="${H - pad.bottom}" stroke="rgba(255,255,255,0.2)"/>
          <line x1="${pad.left}" y1="${H - pad.bottom}" x2="${W - pad.right}" y2="${H - pad.bottom}" stroke="rgba(255,255,255,0.2)"/>
          ${paths}
          <text x="${W / 2}" y="${H - 1}" text-anchor="middle" fill="#8b949e" font-size="8">Throw (Visit #)</text>
        </svg>
      </div>
    `;
  }

  function render() {
    const filtered = selectedLeg === "all" ? throwsAll : throwsAll.filter(t => t.legIndex === selectedLeg);
    const p1Pts = [], p2Pts = [];
    const p1Rem = [], p2Rem = [];
    const legDividers = [];
    let c1 = 0, c2 = 0, lastLegSeen = null;

    filtered.forEach(t => {
      const detail = Array.isArray(t.dartBreakdown) ? t.dartBreakdown.map(d => d.label).join(", ") : "";
      if (t.playerIndex === 0) {
        c1++;
        if (selectedLeg === "all" && lastLegSeen !== null && t.legIndex !== lastLegSeen) {
          legDividers.push({ x: Math.max(c1, c2), leg: t.legIndex });
        }
        p1Pts.push({ x: c1, y: t.score, score: t.score, left: t.scoreLeft, bust: t.bust, legIndex: t.legIndex, player: p1Name, detail });
        p1Rem.push({ x: c1, y: t.scoreLeft, score: t.score, left: t.scoreLeft, bust: t.bust, legIndex: t.legIndex, player: p1Name, detail });
      } else {
        c2++;
        if (selectedLeg === "all" && lastLegSeen !== null && t.legIndex !== lastLegSeen) {
          legDividers.push({ x: Math.max(c1, c2), leg: t.legIndex });
        }
        p2Pts.push({ x: c2, y: t.score, score: t.score, left: t.scoreLeft, bust: t.bust, legIndex: t.legIndex, player: p2Name, detail });
        p2Rem.push({ x: c2, y: t.scoreLeft, score: t.score, left: t.scoreLeft, bust: t.bust, legIndex: t.legIndex, player: p2Name, detail });
      }
      lastLegSeen = t.legIndex;
    });

    const xMax = Math.max(1, c1, c2);
    const remTicks = [0, Math.round(startingScore * 0.25), Math.round(startingScore * 0.5), Math.round(startingScore * 0.75), startingScore];
    const legFilterHtml = legNums.length > 1
      ? `<div class="lineplot-leg-filter">
          <button type="button" class="btn btn-sm ${selectedLeg === "all" ? "btn-gold" : "btn-secondary"}" data-leg="all">All Legs</button>
          ${legNums.map(l => `<button type="button" class="btn btn-sm ${selectedLeg === l ? "btn-gold" : "btn-secondary"}" data-leg="${l}">Leg ${l}</button>`).join("")}
         </div>`
      : "";

    containerEl.innerHTML = `
      <div class="lineplot-header">
        <div class="lineplot-legend">
          <span><i style="background:#e3b341;"></i>${esc(p1Name)}</span>
          <span><i style="background:#2ea043;"></i>${esc(p2Name)}</span>
          <span class="lineplot-bust-key">× Bust</span>
        </div>
        ${legFilterHtml}
      </div>
      <div class="lineplot-grid">
        ${buildSvg("Points per Throw (Visit Score)", 180, [0, 60, 100, 140, 180], [{ color: "#e3b341", points: p1Pts }, { color: "#2ea043", points: p2Pts }], xMax, legDividers, false)}
        ${buildSvg("Remaining Score Progression", startingScore, remTicks, [{ color: "#e3b341", points: p1Rem }, { color: "#2ea043", points: p2Rem }], xMax, legDividers, true)}
      </div>
    `;

    containerEl.querySelectorAll(".lineplot-leg-filter button").forEach(btn => {
      btn.addEventListener("click", () => {
        selectedLeg = btn.dataset.leg === "all" ? "all" : parseInt(btn.dataset.leg, 10);
        render();
      });
    });
  }

  render();
};

App.saveRecentMatchHistory = function(match) {
  if (!match || !match.isFinished || match._savedToRecentHistory) return;
  try {
    const key = "darts_recent_matches";
    const list = JSON.parse(localStorage.getItem(key) || "[]");
    const entry = {
      id: match.id,
      timestamp: Date.now(),
      player1: match.player1,
      player2: match.player2,
      startingScore: match.startingScore,
      doubleOut: match.doubleOut,
      legsP1: match.legsP1,
      legsP2: match.legsP2,
      winner: match.winner,
      p1Stats: match.getPlayerStats(0),
      p2Stats: match.getPlayerStats(1),
      throws: match.getMatchThrows()
    };
    const next = [entry, ...list.filter(item => item && item.id !== match.id)].slice(0, 30);
    localStorage.setItem(key, JSON.stringify(next));
    match._savedToRecentHistory = true;
  } catch (e) {}
};

App.handleMatchFinish = function(state) {
  const modal = document.getElementById("modal-match-finish");
  document.getElementById("modal-winner-name").textContent = `Winner: ${state.winner}`;
  document.getElementById("modal-match-score-summary").textContent = `${state.player1} ${state.legsP1} - ${state.legsP2} ${state.player2}`;
  const s1 = state.p1Stats || {};
  const s2 = state.p2Stats || {};
  const rowHtml = (name, s) => `
    <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:0.4rem; margin-bottom:0.45rem;">
      <strong>${App.escapeHtml(name)}</strong>
      <span>3DA: <strong>${s.threeDartAvg || 0}</strong> | F9: <strong>${s.first9Avg || 0}</strong> | Dbl: <strong>${s.checkoutPct || 0}%</strong> (${s.doubleHits || 0}/${s.doubleAttempts || 0}) | HiOut: <strong>${s.highestCheckout || "-"}</strong> | Best: <strong>${s.bestLegDarts ? s.bestLegDarts + "d" : "-"}</strong> | 180/140+/100+: <strong>${s.count180 || 0}/${s.count140 || 0}/${s.count100 || 0}</strong></span>
    </div>
  `;
  document.getElementById("modal-match-stats-details").innerHTML = rowHtml(state.player1, s1) + rowHtml(state.player2, s2);

  const chartEl = document.getElementById("modal-match-finish-chart");
  if (chartEl && App.activeMatch) {
    App.renderMatchLinePlot(chartEl, {
      player1: state.player1,
      player2: state.player2,
      startingScore: state.startingScore,
      throws: App.activeMatch.getMatchThrows()
    });
  }
  if (App.activeMatch) App.saveRecentMatchHistory(App.activeMatch);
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
    : (App.currentVisitKey || App.lastCameraVisitKey || "");
  fetch(`${base}/api/camera/reset`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(dartIndex ? { visitKey: vk, dartIndex } : { visitKey: vk })
  }).catch(() => {});
};

App.renderCameraThumbStrip = function(prefix, thumbs, allowDelete, alwaysShow = false) {
  const strip = document.getElementById(`${prefix}-camera-strip`);
  if (!strip) return;
  const list = Array.isArray(thumbs) ? thumbs : [null, null, null];
  const base = (App.sync && App.sync.serverBase) || "";
  const hasAny = list.some(Boolean);
  strip.style.display = (alwaysShow || hasAny) ? "block" : "none";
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
  [badge, remBadge].filter(Boolean).forEach(el => {
    el.textContent = text;
    el.style.color = count > 0 ? "var(--accent-gold)" : "";
    el.style.borderColor = count > 0 ? "var(--accent-gold)" : "";
  });
  App.renderCameraThumbStrip("scorer", thumbs, true);
  App.renderCameraThumbStrip("rem", thumbs, true);
  App.renderCameraThumbStrip("sp", thumbs, false);
  App.renderCameraThumbStrip("insp", thumbs, true, true);
  const inspCount = document.getElementById("insp-staged-count");
  if (inspCount) inspCount.textContent = `${count}/3`;
  if (data && (data.committed || data.undone) && App.refreshInspectorHistory) {
    App.refreshInspectorHistory();
  }
};

App.recordActiveTournamentMatch = function() {
  if (!App.activeMatch || !App.activeMatch.isFinished || App.activeMatch._recordedToTournament) return false;
  if (!App.currentTournamentMatch || !App.activeTournament) return false;
  App.activeTournament.recordMatchResult(App.currentTournamentMatch.id, {
    winner: App.activeMatch.winner,
    legsP1: App.activeMatch.legsP1,
    legsP2: App.activeMatch.legsP2,
    p1Stats: App.activeMatch.getPlayerStats(0),
    p2Stats: App.activeMatch.getPlayerStats(1),
    throws: App.activeMatch.getMatchThrows(),
    startingScore: App.activeMatch.startingScore,
    doubleOut: App.activeMatch.doubleOut
  });
  App.activeMatch._recordedToTournament = true;
  App.saveTournamentToStorage();
  return true;
};

App.initScorerUI = function() {
  function exitMatch(recordIfUnrecorded) {
    if (recordIfUnrecorded) {
      App.recordActiveTournamentMatch();
    }
    if (App.sync) App.sync.broadcast({ active: false });
    const wasTournament = Boolean(App.currentTournamentMatch && App.activeTournament);
    App.currentTournamentMatch = null;
    const badge = document.getElementById("tournament-context-badge");
    if (badge) badge.style.display = "none";
    App.activeMatch = null;
    if (App.renderInspectorScore) App.renderInspectorScore(null);
    if (wasTournament) {
      App.showView("tourneyDash");
    } else {
      App.showView("home");
    }
  }
  App.exitMatch = exitMatch;

  document.getElementById("btn-finish-modal-ok").addEventListener("click", () => {
    document.getElementById("modal-match-finish").style.display = "none";
    exitMatch(true);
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
      exitMatch(true);
      return;
    }
    if (confirm("Exit current match?")) {
      exitMatch(false);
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
      if (res.status >= 400 && res.status < 500) {
        savePendingCommits(getPendingCommits().filter(q => q.visitKey !== item.visitKey));
        continue;
      }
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
        if (App.activeMatch.getStatePayload().isBullOffDue) return;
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
          const enteredVal = typeof action.enteredScore === "number" ? action.enteredScore : (action.score || 0);
          App.activeMatch.recordVisit({
            score: enteredVal,
            dartsCount: action.dartsCount || 3,
            doubleAttempts: action.doubleAttempts || 0,
            bust: Boolean(action.bust)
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
