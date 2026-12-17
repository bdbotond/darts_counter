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

App.renderScorerBoardSwitcher = function() {
  if (typeof document === "undefined") return;
  const boardId = App.focusedBoardId || "1";
  const switcherEl = document.getElementById("scorer-board-switcher");
  if (!switcherEl || !App.getBoardIds) return;
  const ids = App.getBoardIds();
  if (ids.length > 1) {
    switcherEl.style.display = "flex";
    switcherEl.innerHTML = "";
    ids.forEach(id => {
      const b = App.boards[id];
      const btn = document.createElement("button");
      btn.type = "button";
      const isFocused = id === boardId;
      btn.className = "btn btn-sm " + (isFocused ? "btn-gold" : "btn-secondary");
      if (b && b.match) {
        const st = b.match.getStatePayload();
        const p = App.getMatchPlayers(st);
        const tag = b.match.isFinished ? "🏆" : `${st.scores[0]}-${st.scores[1]}`;
        btn.textContent = `B${id}: ${p[0]} vs ${p[1]} (${tag})`;
      } else {
        btn.textContent = `Board ${id}: Free`;
      }
      btn.addEventListener("click", () => App.focusBoard(id, true));
      switcherEl.appendChild(btn);
    });
  } else {
    switcherEl.style.display = "none";
  }
};

App.renderScorer = function(opts = {}) {
  const boardId = App.focusedBoardId || "1";
  const board = App.getBoard ? App.getBoard(boardId) : null;
  const match = board ? board.match : App.activeMatch;

  App.renderScorerBoardSwitcher();

  const grid2p = document.getElementById("scorer-scoreboard-2p");
  const gridMulti = document.getElementById("scorer-scoreboard-multi");
  if (!match) {
    if (grid2p) grid2p.style.display = "none";
    if (gridMulti) {
      gridMulti.style.display = "none";
      gridMulti.innerHTML = "";
    }
    const badge = document.getElementById("match-info-badge");
    if (badge) badge.textContent = `Board ${boardId}: Free`;
    return;
  }
  const state = App.getBoardStatePayload ? App.getBoardStatePayload(boardId) : match.getStatePayload();
  const players = App.getMatchPlayers(state);
  const legs = App.getMatchLegs(state);
  const statsList = App.getMatchPlayerStats(state);
  const checkouts = Array.isArray(state.checkouts) ? state.checkouts : [state.p1Checkout, state.p2Checkout];
  const recentVisits = Array.isArray(state.recentVisits) ? state.recentVisits : [state.p1Visits, state.p2Visits];

  if (players.length === 2) {
    if (grid2p) grid2p.style.display = "";
    if (gridMulti) gridMulti.style.display = "none";

    const p1Box = document.getElementById("scorer-p1-box");
    document.getElementById("scorer-p1-name").textContent = players[0];
    document.getElementById("scorer-p1-legs").textContent = legs[0];
    document.getElementById("scorer-legs-target-p1").textContent = state.legsToWin;
    document.getElementById("scorer-p1-score").textContent = state.scores[0];
    document.getElementById("scorer-p1-checkout").textContent = checkouts[0] ? `🎯 ${checkouts[0]}` : "";
    document.getElementById("scorer-p1-avg").textContent = statsList[0].threeDartAvg;
    document.getElementById("scorer-p1-darts").textContent = statsList[0].totalDarts;
    document.getElementById("scorer-p1-dbl").textContent = `${statsList[0].checkoutPct}%`;

    const p2Box = document.getElementById("scorer-p2-box");
    document.getElementById("scorer-p2-name").textContent = players[1];
    document.getElementById("scorer-p2-legs").textContent = legs[1];
    document.getElementById("scorer-legs-target-p2").textContent = state.legsToWin;
    document.getElementById("scorer-p2-score").textContent = state.scores[1];
    document.getElementById("scorer-p2-checkout").textContent = checkouts[1] ? `🎯 ${checkouts[1]}` : "";
    document.getElementById("scorer-p2-avg").textContent = statsList[1].threeDartAvg;
    document.getElementById("scorer-p2-darts").textContent = statsList[1].totalDarts;
    document.getElementById("scorer-p2-dbl").textContent = `${statsList[1].checkoutPct}%`;

    if (state.currentTurn === 0) {
      p1Box.classList.add("active-turn"); p2Box.classList.remove("active-turn");
    } else {
      p2Box.classList.add("active-turn"); p1Box.classList.remove("active-turn");
    }

    App.renderVisitHistory(document.getElementById("scorer-p1-hist"), recentVisits[0]);
    App.renderVisitHistory(document.getElementById("scorer-p2-hist"), recentVisits[1]);
  } else {
    if (grid2p) grid2p.style.display = "none";
    if (gridMulti) {
      gridMulti.style.display = "grid";
      gridMulti.dataset.playerCount = String(players.length);
      gridMulti.innerHTML = "";
      const frag = document.createDocumentFragment();
      players.forEach((name, idx) => {
        const st = statsList[idx] || {};
        const co = checkouts[idx] || "";
        const box = document.createElement("div");
        box.className = "player-box multi-player-box" + (state.currentTurn === idx ? " active-turn" : "");
        box.id = `scorer-multi-p-${idx}`;
        box.title = state.historyLength === 0 ? "Click to set as starting player" : "";
        box.innerHTML = `
          <div class="player-head">
            <div class="player-name">${App.escapeHtml(name)}</div>
            <div class="player-legs">Legs <span>${legs[idx] ?? 0}</span>/<span>${state.legsToWin}</span></div>
          </div>
          <div class="score-display">${state.scores[idx]}</div>
          <div class="checkout-box">${co ? `🎯 ${App.escapeHtml(co)}` : ""}</div>
          <div class="card-hist-strip" id="scorer-multi-hist-${idx}"></div>
          <div class="player-stats-mini">
            <div>Avg <strong>${st.threeDartAvg || 0}</strong></div>
            <div>Darts <strong>${st.totalDarts || 0}</strong></div>
            <div>Dbl <strong>${st.checkoutPct || 0}%</strong></div>
          </div>
        `;
        box.addEventListener("click", () => {
          const bId = App.focusedBoardId || "1";
          const bMatch = App.getBoard ? App.getBoard(bId).match : App.activeMatch;
          if (bMatch && bMatch.setStartingPlayer(idx)) {
            if (App.updateMatchInfoBadge) App.updateMatchInfoBadge(bMatch);
            if (App.commitBoardUpdate) App.commitBoardUpdate(bId);
            else App.renderScorer();
          }
        });
        const histEl = box.querySelector(".card-hist-strip");
        App.renderVisitHistory(histEl, (recentVisits[idx] || []).slice(-5));
        frag.appendChild(box);
      });
      gridMulti.appendChild(frag);
    }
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
    App.openBullOffModal(boardId);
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

  if (App.renderInspectorScore && boardId === (App.inspectorBoardId || "1")) {
    App.renderInspectorScore(state);
  }
  if (!opts.skipBroadcast && App.sync) {
    App.sync.broadcast(state, boardId);
  }
  if (state.isFinished) App.handleMatchFinish(state, boardId);
};

App._plotSeq = 0;

App.renderMatchLinePlot = function(containerEl, matchData) {
  if (!containerEl) return;
  const esc = App.escapeHtml;
  const throwsAll = Array.isArray(matchData && matchData.throws) ? matchData.throws : [];
  const players = App.getMatchPlayers(matchData);
  const startingScore = (matchData && matchData.startingScore) || 501;
  const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

  if (throwsAll.length === 0) {
    containerEl.innerHTML = `<div class="lineplot-empty">No throw-by-throw data recorded for this match.</div>`;
    return;
  }

  const getPalette = () => {
    const isLight = Boolean(document.documentElement && document.documentElement.dataset && document.documentElement.dataset.theme === "light");
    const colors = App.getPlayerColors(players.length, isLight);
    return isLight
      ? {
          colors, bust: "#d93025",
          bg: "#f4faf5", grid: "rgba(19,36,24,0.11)", divider: "rgba(19,36,24,0.24)",
          tick: "#4b6653", axis: "#4b6653", dotStroke: "#ffffff",
          zone140: "rgba(217,48,37,0.08)", zone100: "rgba(31,138,59,0.08)"
        }
      : {
          colors, bust: "#f85149",
          bg: "rgba(255,255,255,0.025)", grid: "rgba(255,255,255,0.08)", divider: "rgba(255,255,255,0.22)",
          tick: "#8b949e", axis: "#6e7681", dotStroke: "#0d1117",
          zone140: "rgba(242,184,75,0.07)", zone100: "rgba(63,182,139,0.05)"
        };
  };

  const legNums = [...new Set(throwsAll.map(t => t.legIndex))].sort((a, b) => a - b);
  let selectedLeg = "all";
  const uid = `lp${++App._plotSeq}`;

  // Monotone cubic (Fritsch-Carlson) path: smooth, never overshoots the data.
  function smoothPath(pts) {
    const n = pts.length;
    if (n === 0) return "";
    if (n === 1) return `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    const dx = [], m = [], t = new Array(n);
    for (let i = 0; i < n - 1; i++) {
      dx.push(pts[i + 1][0] - pts[i][0] || 1e-6);
      m.push((pts[i + 1][1] - pts[i][1]) / dx[i]);
    }
    t[0] = m[0]; t[n - 1] = m[n - 2];
    for (let i = 1; i < n - 1; i++) t[i] = (m[i - 1] * m[i] <= 0) ? 0 : (m[i - 1] + m[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
      const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
      if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
    }
    let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < n - 1; i++) {
      const c1x = pts[i][0] + dx[i] / 3, c1y = pts[i][1] + t[i] * dx[i] / 3;
      const c2x = pts[i + 1][0] - dx[i] / 3, c2y = pts[i + 1][1] - t[i + 1] * dx[i] / 3;
      d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${pts[i + 1][0].toFixed(1)},${pts[i + 1][1].toFixed(1)}`;
    }
    return d;
  }

  function buildSvg(title, kind, yMax, yTicks, seriesList, xMax, legDividers, pal) {
    const W = 460, H = 240;
    const pad = { top: 30, right: 18, bottom: 32, left: 42 };
    const pw = W - pad.left - pad.right;
    const ph = H - pad.top - pad.bottom;
    const base = pad.top + ph;
    const xScale = (x) => pad.left + (xMax <= 1 ? pw / 2 : ((x - 1) / (xMax - 1)) * pw);
    const yScale = (y) => pad.top + ph - (Math.max(0, Math.min(yMax, y)) / yMax) * ph;
    const gid = (c) => `${uid}-${kind}-${c}`;

    let defs = `<defs>`;
    seriesList.forEach((s, i) => {
      defs += `<linearGradient id="${gid("g" + i)}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${s.color}" stop-opacity="0.34"/>
        <stop offset="100%" stop-color="${s.color}" stop-opacity="0.02"/></linearGradient>`;
    });
    defs += `</defs>`;

    let bg = `<rect x="${pad.left}" y="${pad.top}" width="${pw}" height="${ph}" rx="6" fill="${pal.bg}"/>`;
    if (kind === "points") {
      // soft scoring zones: 100+ and 140+
      bg += `<rect x="${pad.left}" y="${yScale(180)}" width="${pw}" height="${yScale(140) - yScale(180)}" fill="${pal.zone140}"/>`;
      bg += `<rect x="${pad.left}" y="${yScale(140)}" width="${pw}" height="${yScale(100) - yScale(140)}" fill="${pal.zone100}"/>`;
    }

    let grid = "";
    yTicks.forEach(yv => {
      const yy = yScale(yv);
      grid += `<line x1="${pad.left}" y1="${yy.toFixed(1)}" x2="${W - pad.right}" y2="${yy.toFixed(1)}" stroke="${pal.grid}" stroke-width="1"/>`;
      grid += `<text x="${pad.left - 8}" y="${(yy + 3.5).toFixed(1)}" text-anchor="end" fill="${pal.tick}" font-size="10" font-family="${FONT}">${yv}</text>`;
    });
    const stepX = Math.max(1, Math.ceil(xMax / 10));
    for (let x = 1; x <= xMax; x += stepX) {
      grid += `<text x="${xScale(x).toFixed(1)}" y="${H - 14}" text-anchor="middle" fill="${pal.tick}" font-size="10" font-family="${FONT}">${x}</text>`;
    }

    let dividers = "";
    legDividers.forEach(d => {
      const xx = ((xScale(d.x) + xScale(Math.max(1, d.x - 1))) / 2).toFixed(1);
      dividers += `<line x1="${xx}" y1="${pad.top}" x2="${xx}" y2="${base}" stroke="${pal.divider}" stroke-dasharray="3,4"/>`;
      dividers += `<text x="${(Number(xx) + 4).toFixed(1)}" y="${pad.top + 11}" fill="${pal.tick}" font-size="9" font-weight="600" font-family="${FONT}">LEG ${d.leg}</text>`;
    });

    let avgLines = "", paths = "", marks = "";
    seriesList.forEach((s, si) => {
      const pts = s.points;
      if (pts.length === 0) return;

      if (kind === "points") {
        const valid = pts.filter(p => !p.bust);
        const avg = valid.length ? valid.reduce((a, p) => a + p.y, 0) / pts.length : 0;
        if (avg > 0) {
          const ay = yScale(avg).toFixed(1);
          avgLines += `<line x1="${pad.left}" y1="${ay}" x2="${W - pad.right}" y2="${ay}" stroke="${s.color}" stroke-opacity="0.55" stroke-dasharray="5,4" stroke-width="1.2"/>`;
        }
      }

      // segments (remaining score breaks cleanly between legs)
      const segments = [];
      let cur = [], prevLeg = null;
      pts.forEach(pt => {
        if (kind === "remaining" && prevLeg !== null && pt.legIndex !== prevLeg && cur.length) { segments.push(cur); cur = []; }
        cur.push(pt); prevLeg = pt.legIndex;
      });
      if (cur.length) segments.push(cur);

      segments.forEach(seg => {
        const xy = seg.map(p => [xScale(p.x), yScale(p.y)]);
        const line = smoothPath(xy);
        if (seg.length > 1) {
          const area = `${line} L${xy[xy.length - 1][0].toFixed(1)},${base} L${xy[0][0].toFixed(1)},${base} Z`;
          paths += `<path d="${area}" fill="url(#${gid("g" + si)})" stroke="none"/>`;
          paths += `<path d="${line}" fill="none" stroke="${s.color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
        }
      });

      pts.forEach(pt => {
        const cx = xScale(pt.x), cy = yScale(pt.y);
        const detail = pt.detail ? ` [${pt.detail}]` : "";
        const tip = `${pt.player} - Leg ${pt.legIndex}, visit ${pt.x}: ${pt.bust ? "BUST" : pt.score + " pts"}, ${pt.left} left${detail}`;
        const hit = `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="9" fill="transparent"><title>${esc(tip)}</title></circle>`;
        if (pt.bust) {
          marks += `<g stroke="${pal.bust}" stroke-width="2" stroke-linecap="round"><line x1="${(cx - 4).toFixed(1)}" y1="${(cy - 4).toFixed(1)}" x2="${(cx + 4).toFixed(1)}" y2="${(cy + 4).toFixed(1)}"/><line x1="${(cx - 4).toFixed(1)}" y1="${(cy + 4).toFixed(1)}" x2="${(cx + 4).toFixed(1)}" y2="${(cy - 4).toFixed(1)}"/></g>${hit}`;
        } else if (kind === "points" && pt.score === 180) {
          marks += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="7" fill="none" stroke="${s.color}" stroke-opacity="0.5" stroke-width="1.5"/>`;
          marks += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.8" fill="${s.color}" stroke="${pal.dotStroke}" stroke-width="1.5"/>${hit}`;
        } else if (kind === "remaining" && pt.legWon) {
          marks += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="5.5" fill="#fff" stroke="${s.color}" stroke-width="2.5"/>`;
          marks += `<text x="${(cx - 7).toFixed(1)}" y="${(cy - 9).toFixed(1)}" text-anchor="end" fill="${s.color}" font-size="10" font-weight="700" font-family="${FONT}">Checkout</text>${hit}`;
        } else {
          marks += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.4" fill="${s.color}" stroke="${pal.dotStroke}" stroke-width="1.5"/>${hit}`;
        }
      });
    });

    return `
      <div class="lineplot-card">
        <div class="lineplot-title">${esc(title)}</div>
        <svg viewBox="0 0 ${W} ${H}" class="lineplot-svg" role="img" aria-label="${esc(title)}" font-family="${FONT}">
          ${defs}${bg}${grid}${dividers}${avgLines}${paths}${marks}
          <text x="${(pad.left + pw / 2).toFixed(1)}" y="${H - 1}" text-anchor="middle" fill="${pal.axis}" font-size="9" font-family="${FONT}">Visit number</text>
        </svg>
      </div>`;
  }

  function render() {
    const pal = getPalette();
    const filtered = selectedLeg === "all" ? throwsAll : throwsAll.filter(t => t.legIndex === selectedLeg);
    const ptsByP = players.map(() => []);
    const remByP = players.map(() => []);
    const counts = new Array(players.length).fill(0);
    const legDividers = [];
    let lastLegSeen = null;

    filtered.forEach(t => {
      const detail = Array.isArray(t.dartBreakdown) ? t.dartBreakdown.map(d => d.label).join(", ") : "";
      const pIdx = (typeof t.playerIndex === "number" && t.playerIndex >= 0 && t.playerIndex < players.length) ? t.playerIndex : 0;
      counts[pIdx]++;
      if (selectedLeg === "all" && lastLegSeen !== null && t.legIndex !== lastLegSeen &&
          !legDividers.some(d => d.leg === t.legIndex)) {
        legDividers.push({ x: Math.max(...counts), leg: t.legIndex });
      }
      const x = counts[pIdx];
      const base = { x, score: t.score, left: t.scoreLeft, bust: t.bust, legIndex: t.legIndex, legWon: t.legWon, player: players[pIdx], detail };
      ptsByP[pIdx].push({ ...base, y: t.score });
      remByP[pIdx].push({ ...base, y: t.scoreLeft });
      lastLegSeen = t.legIndex;
    });

    const xMax = Math.max(1, ...counts);
    const remTicks = [0, 0.25, 0.5, 0.75, 1].map(f => Math.round(startingScore * f));
    const stat = (pts) => {
      const ok = pts.filter(p => !p.bust);
      const avg = pts.length ? ok.reduce((a, p) => a + p.y, 0) / pts.length : 0;
      const best = ok.reduce((m, p) => Math.max(m, p.y), 0);
      return { avg: avg.toFixed(1), best, busts: pts.length - ok.length };
    };
    const chip = (name, color, s) => `<span class="lineplot-chip" style="border-color:${color}55;">
        <i style="background:${color};"></i><b>${esc(name)}</b>
        <em>avg ${s.avg}/visit</em><em>best ${s.best}</em>${s.busts ? `<em class="bust">${s.busts} bust</em>` : ""}</span>`;
    const legendHtml = players.map((name, i) => chip(name, pal.colors[i], stat(ptsByP[i]))).join("");
    const seriesPts = players.map((_, i) => ({ color: pal.colors[i], points: ptsByP[i] }));
    const seriesRem = players.map((_, i) => ({ color: pal.colors[i], points: remByP[i] }));

    const legFilterHtml = legNums.length > 1
      ? `<div class="lineplot-leg-filter">
          <button type="button" class="btn btn-sm ${selectedLeg === "all" ? "btn-gold" : "btn-secondary"}" data-leg="all">All legs</button>
          ${legNums.map(l => `<button type="button" class="btn btn-sm ${selectedLeg === l ? "btn-gold" : "btn-secondary"}" data-leg="${l}">Leg ${l}</button>`).join("")}
         </div>` : "";

    containerEl.innerHTML = `
      <div class="lineplot-header">
        <div class="lineplot-legend">${legendHtml}</div>
        ${legFilterHtml}
      </div>
      <div class="lineplot-grid">
        ${buildSvg("Points scored per visit", "points", 180, [0, 60, 100, 140, 180], seriesPts, xMax, legDividers, pal)}
        ${buildSvg("Score remaining (countdown)", "remaining", startingScore, remTicks, seriesRem, xMax, legDividers, pal)}
      </div>
      <div class="lineplot-note">Dashed line = visit average &middot; &times; = bust &middot; ringed dot = 180 &middot; hover points for details</div>`;

    containerEl.querySelectorAll(".lineplot-leg-filter button").forEach(btn => {
      btn.addEventListener("click", () => {
        selectedLeg = btn.dataset.leg === "all" ? "all" : parseInt(btn.dataset.leg, 10);
        render();
      });
    });
  }

  containerEl._rerenderPlot = render;
  render();
};

App.downloadFile = function(filename, content, mimeType) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType || "text/plain;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

App.getRecentMatchHistory = function() {
  try {
    const list = JSON.parse(localStorage.getItem("darts_recent_matches") || "[]");
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
};

App.buildMatchCSV = function(matchData) {
  if (!matchData) return "";
  const esc = (v) => {
    const s = String(v ?? "");
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const players = App.getMatchPlayers(matchData);
  const legs = App.getMatchLegs(matchData);
  const statsList = App.getMatchPlayerStats(matchData);
  const throwsList = Array.isArray(matchData.throws) ? matchData.throws : [];
  const ts = matchData.timestamp ? new Date(matchData.timestamp).toISOString() : new Date().toISOString();

  const lines = [
    ["Match", players.join(" vs "), "Score", legs.join(" - "), "Winner", matchData.winner || "", "Rules", `${matchData.startingScore || 501} ${matchData.doubleOut !== false ? "Double Out" : "Single Out"}`, "Played At", ts].map(esc).join(","),
    "",
    "=== MATCH STATS ===",
    ["Player", "Legs Won", "Legs Lost", "3-Dart Avg", "First-9 Avg", "Checkout %", "Doubles Hit", "Doubles Attempted", "180s", "140+", "100+", "60+", "Highest Visit", "Highest Checkout", "Best Leg (Darts)", "Busts", "Total Score", "Total Darts"].map(esc).join(",")
  ];
  players.forEach((p, idx) => {
    const s = statsList[idx] || {};
    const won = legs[idx] ?? s.legsWon ?? 0;
    const lost = typeof s.legsLost === "number" ? s.legsLost : legs.reduce((acc, w, i) => acc + (i === idx ? 0 : (w || 0)), 0);
    lines.push([p, won, lost, s.threeDartAvg || 0, s.first9Avg || 0, `${s.checkoutPct || 0}%`, s.doubleHits || 0, s.doubleAttempts || 0, s.count180 || 0, s.count140 || 0, s.count100 || 0, s.count60 || 0, s.highestVisit || 0, s.highestCheckout || 0, s.bestLegDarts || "-", s.bustCount || 0, s.totalScore || 0, s.totalDarts || 0].map(esc).join(","));
  });
  lines.push(
    "",
    "=== THROWS ===",
    ["Leg", "Visit #", "Player", "Score", "Score Before", "Remaining", "Darts", "Doubles Attempted", "Double Hit", "Bust", "Leg Won", "Dart Breakdown"].map(esc).join(",")
  );
  throwsList.forEach(t => {
    const detail = Array.isArray(t.dartBreakdown) ? t.dartBreakdown.map(d => d.label).join(" ") : "";
    lines.push([t.legIndex, t.visitNumber, t.player, t.score, t.scoreBefore, t.scoreLeft, t.dartsCount, t.doubleAttempts || 0, t.doubleHit || 0, t.bust ? "YES" : "NO", t.legWon ? "YES" : "NO", detail].map(esc).join(","));
  });
  return lines.join("\r\n");
};

App.getMatchFileStem = function(matchData) {
  const clean = (s) => String(s || "player").trim().replace(/[^a-zA-Z0-9_-]+/g, "_");
  const players = App.getMatchPlayers(matchData);
  if (players.length === 2) return `${clean(players[0])}_vs_${clean(players[1])}`;
  return `${players.length}p_${players.slice(0, 3).map(clean).join("_")}`;
};

App.downloadMatchCSV = function(matchData) {
  if (!matchData) return;
  App.downloadFile(`${App.getMatchFileStem(matchData)}_results.csv`, App.buildMatchCSV(matchData), "text/csv;charset=utf-8;");
};

App.downloadMatchJSON = function(matchData) {
  if (!matchData) return;
  App.downloadFile(`${App.getMatchFileStem(matchData)}_results.json`, JSON.stringify(matchData, null, 2), "application/json;charset=utf-8;");
};

App.downloadPlotPNG = function(containerEl, matchData) {
  if (!containerEl) return;
  const svgs = Array.from(containerEl.querySelectorAll("svg.lineplot-svg"));
  if (svgs.length === 0) {
    alert("No plot available to save for this match.");
    return;
  }

  const scale = 2;
  const cardW = 420, cardH = 235, pad = 20, headerH = 52;
  const totalW = pad * 2 + cardW * svgs.length + (svgs.length - 1) * 16;
  const totalH = headerH + cardH + pad;
  const canvas = document.createElement("canvas");
  canvas.width = totalW * scale;
  canvas.height = totalH * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(scale, scale);

  const isLight = Boolean(document.documentElement && document.documentElement.dataset && document.documentElement.dataset.theme === "light");
  ctx.fillStyle = isLight ? "#f2faf4" : "#0d1117";
  ctx.fillRect(0, 0, totalW, totalH);

  const players = App.getMatchPlayers(matchData);
  const colors = App.getPlayerColors(players.length, isLight);
  ctx.fillStyle = isLight ? "#132418" : "#f0f6fc";
  ctx.font = "bold 15px system-ui, -apple-system, sans-serif";
  ctx.fillText(App.formatMatchScoreSummary(matchData), pad, 24);

  let curX = pad;
  ctx.font = "12px system-ui, -apple-system, sans-serif";
  players.forEach((name, idx) => {
    const labelW = ctx.measureText(name).width;
    if (curX + 22 + labelW > totalW - pad) return;
    ctx.fillStyle = colors[idx];
    ctx.beginPath(); ctx.arc(curX + 6, 40, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = isLight ? "#132418" : "#c9d1d9";
    ctx.fillText(name, curX + 16, 44);
    curX += 32 + labelW;
  });

  const titles = Array.from(containerEl.querySelectorAll(".lineplot-title")).map(el => el.textContent || "");
  const loadSvg = (svgEl) => new Promise((resolve, reject) => {
    const clone = svgEl.cloneNode(true);
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    const svgStr = new XMLSerializer().serializeToString(clone);
    const url = URL.createObjectURL(new Blob([svgStr], { type: "image/svg+xml;charset=utf-8" }));
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = (err) => { URL.revokeObjectURL(url); reject(err); };
    img.src = url;
  });

  Promise.all(svgs.map(loadSvg)).then(imgs => {
    imgs.forEach((img, idx) => {
      const x = pad + idx * (cardW + 16);
      const y = headerH;
      ctx.fillStyle = isLight ? "#ffffff" : "#161b22";
      ctx.strokeStyle = isLight ? "#c5e1cd" : "#30363d";
      ctx.lineWidth = 1;
      ctx.fillRect(x, y, cardW, cardH);
      ctx.strokeRect(x, y, cardW, cardH);

      ctx.fillStyle = isLight ? "#4b6653" : "#8b949e";
      ctx.font = "bold 11px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(titles[idx] || "", x + cardW / 2, y + 16);
      ctx.textAlign = "left";
      const dw = cardW - 20, dh = dw * (img.naturalHeight && img.naturalWidth ? img.naturalHeight / img.naturalWidth : 0.52);
      ctx.drawImage(img, x + 10, y + 22, dw, Math.min(dh, cardH - 28));
    });

    canvas.toBlob(blob => {
      if (blob) App.downloadFile(`${App.getMatchFileStem(matchData || {})}_plot.png`, blob, "image/png");
    }, "image/png");
  }).catch(() => {});
};

App.saveRecentMatchHistory = function(match, board = null) {
  if (!match || !match.isFinished || match._savedToRecentHistory) return;
  try {
    const key = "darts_recent_matches";
    const list = App.getRecentMatchHistory();
    const players = App.getMatchPlayers(match);
    const legsWon = App.getMatchLegs(match);
    const playerStats = players.map((_, i) => match.getPlayerStats(i));
    const tm = (board && board.tournamentMatch) || (!board ? App.currentTournamentMatch : null);
    const stageName = (board && board.stageName) || (tm && tm.stageName);
    const entry = {
      id: match.id,
      matchId: match.id,
      stage: tm ? (tm.stage || "tournament") : ((board && board.isTournamentMatch) ? "tournament" : "quick"),
      stageName: stageName || (tm ? "Tournament" : (players.length > 2 ? `${players.length}-Player Match` : "Quick Match")),
      timestamp: Date.now(),
      players: [...players],
      player1: players[0],
      player2: players[1],
      startingScore: match.startingScore,
      doubleOut: match.doubleOut,
      legsWon: [...legsWon],
      legsP1: legsWon[0] || 0,
      legsP2: legsWon[1] || 0,
      winner: match.winner,
      playerStats,
      p1Stats: playerStats[0],
      p2Stats: playerStats[1],
      throws: match.getMatchThrows()
    };
    const next = [entry, ...list.filter(item => item && item.id !== match.id)].slice(0, 30);
    localStorage.setItem(key, JSON.stringify(next));
    match._savedToRecentHistory = true;
  } catch (e) {}
};

App.handleMatchFinish = function(state, boardId = null) {
  const bid = String(boardId || App.focusedBoardId || "1");
  const board = App.getBoard ? App.getBoard(bid) : null;
  const match = board ? board.match : App.activeMatch;
  const modal = document.getElementById("modal-match-finish");
  const players = App.getMatchPlayers(state);
  const legsWon = App.getMatchLegs(state);
  const statsList = App.getMatchPlayerStats(state);

  document.getElementById("modal-winner-name").textContent = `Winner: ${state.winner}`;
  document.getElementById("modal-match-score-summary").textContent = App.formatMatchScoreSummary(state);
  const rowHtml = (name, s) => `
    <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:0.4rem; margin-bottom:0.45rem;">
      <strong>${App.escapeHtml(name)}</strong>
      <span>3DA: <strong>${s.threeDartAvg || 0}</strong> | F9: <strong>${s.first9Avg || 0}</strong> | Dbl: <strong>${s.checkoutPct || 0}%</strong> (${s.doubleHits || 0}/${s.doubleAttempts || 0}) | HiOut: <strong>${s.highestCheckout || "-"}</strong> | Best: <strong>${s.bestLegDarts ? s.bestLegDarts + "d" : "-"}</strong> | 180/140+/100+: <strong>${s.count180 || 0}/${s.count140 || 0}/${s.count100 || 0}</strong></span>
    </div>
  `;
  document.getElementById("modal-match-stats-details").innerHTML = players.map((p, i) => rowHtml(p, statsList[i] || {})).join("");

  const matchSnapshot = {
    id: state.id,
    timestamp: Date.now(),
    players: [...players],
    player1: players[0],
    player2: players[1],
    startingScore: state.startingScore,
    doubleOut: state.doubleOut,
    legsWon: [...legsWon],
    legsP1: legsWon[0] || 0,
    legsP2: legsWon[1] || 0,
    winner: state.winner,
    playerStats: statsList,
    p1Stats: statsList[0] || {},
    p2Stats: statsList[1] || {},
    throws: match ? match.getMatchThrows() : []
  };

  const chartEl = document.getElementById("modal-match-finish-chart");
  if (chartEl) {
    App.renderMatchLinePlot(chartEl, matchSnapshot);
  }
  const btnCsv = document.getElementById("btn-finish-save-csv");
  const btnJson = document.getElementById("btn-finish-save-json");
  const btnPlot = document.getElementById("btn-finish-save-plot");
  const btnUndo = document.getElementById("btn-finish-modal-undo");
  const btnCloseDash = document.getElementById("btn-finish-modal-close");
  const btnOk = document.getElementById("btn-finish-modal-ok");

  if (btnCsv) btnCsv.onclick = () => App.downloadMatchCSV(matchSnapshot);
  if (btnJson) btnJson.onclick = () => App.downloadMatchJSON(matchSnapshot);
  if (btnPlot) btnPlot.onclick = () => App.downloadPlotPNG(chartEl, matchSnapshot);
  if (btnUndo) {
    btnUndo.onclick = () => {
      if (App.handleBoardAction) App.handleBoardAction(bid, { type: "UNDO", matchId: state.id, historyLength: state.historyLength });
    };
  }
  if (btnCloseDash) {
    btnCloseDash.style.display = App.activeTournament ? "inline-flex" : "none";
    btnCloseDash.onclick = () => {
      modal.style.display = "none";
      App.showView("tourneyDash");
    };
  }
  if (btnOk) {
    btnOk.onclick = () => {
      modal.style.display = "none";
      if (App.confirmFinishBoard) App.confirmFinishBoard(bid);
    };
  }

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

App.discardStagedDart = function(dartIndex, boardId = null) {
  const base = (App.sync && App.sync.serverBase) || "";
  const bid = String(boardId || App.focusedBoardId || "1");
  const board = App.getBoard ? App.getBoard(bid) : null;
  const match = board ? board.match : App.activeMatch;
  const vk = (match && match.getActiveVisitKey)
    ? match.getActiveVisitKey()
    : ((board && board.camera && board.camera.visitKey) || App.currentVisitKey || "");
  if (!vk) return;
  fetch(`${base}/api/camera/reset`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(dartIndex ? { visitKey: vk, dartIndex, boardId: bid } : { visitKey: vk, boardId: bid })
  }).catch(() => {});
};

App.renderCameraThumbStrip = function(prefix, thumbs, allowDelete, alwaysShow = false, boardId = null) {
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
          del.onclick = (e) => { e.stopPropagation(); App.discardStagedDart(i, boardId); };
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
  const bid = String((data && data.boardId) || App.focusedBoardId || "1");
  const board = (App.boards && App.getBoard) ? App.getBoard(bid) : null;
  const boardMatch = board ? board.match : App.activeMatch;
  const expectedVk = (boardMatch && boardMatch.getActiveVisitKey)
    ? boardMatch.getActiveVisitKey()
    : (App.currentVisitKey || "");
  if (expectedVk && data && data.visitKey && !data.committed && !data.reset) {
    if (data.visitKey !== expectedVk) return;
  }
  const count = (data && typeof data.capturedDarts === "number") ? data.capturedDarts : 0;
  const thumbs = (data && Array.isArray(data.thumbs)) ? data.thumbs : [null, null, null];
  if (board) {
    board.camera = {
      capturedDarts: count,
      thumbs: [...thumbs],
      visitKey: (data && data.visitKey) || expectedVk || ""
    };
  }
  if (bid === (App.focusedBoardId || "1")) {
    App.lastCameraCapturedDarts = count;
    const badge = document.getElementById("scorer-camera-badge");
    if (badge) {
      badge.textContent = `📷 Cam: ${count}/3`;
      badge.style.color = count > 0 ? "var(--accent-gold)" : "";
      badge.style.borderColor = count > 0 ? "var(--accent-gold)" : "";
    }
    App.renderCameraThumbStrip("scorer", thumbs, true, false, bid);
  }
  const remBadge = document.getElementById("rem-camera-badge");
  if (remBadge) {
    remBadge.textContent = `📷 Cam: ${count}/3`;
    remBadge.style.color = count > 0 ? "var(--accent-gold)" : "";
    remBadge.style.borderColor = count > 0 ? "var(--accent-gold)" : "";
  }
  App.renderCameraThumbStrip("rem", thumbs, true, false, bid);
  App.renderCameraThumbStrip("sp", thumbs, false, false, bid);

  if (bid === (App.inspectorBoardId || "1")) {
    App.renderCameraThumbStrip("insp", thumbs, true, true, bid);
    const inspCount = document.getElementById("insp-staged-count");
    if (inspCount) inspCount.textContent = `${count}/3`;
  }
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
    if (App.exitBoardMatch) {
      App.exitBoardMatch(App.focusedBoardId || "1", recordIfUnrecorded);
    }
  }
  App.exitMatch = exitMatch;

  document.getElementById("btn-open-second-screen").addEventListener("click", () => {
    const bid = App.focusedBoardId || "1";
    const baseUrl = window.location.href.split("?")[0].split("#")[0];
    const secondScreenUrl = `${baseUrl}?screen=display&board=${encodeURIComponent(bid)}`;
    const win = window.open(secondScreenUrl, `DartsScoreboard_board_${bid}`, "width=1280,height=720");
    if (win) {
      win.focus();
      setTimeout(() => {
        if (App.broadcastBoardState) App.broadcastBoardState(bid);
      }, 500);
    }
  });

  document.getElementById("btn-exit-match").addEventListener("click", () => {
    const bid = App.focusedBoardId || "1";
    const board = App.getBoard ? App.getBoard(bid) : null;
    const match = (board && board.match) || App.activeMatch;
    if (match && match.isFinished) {
      exitMatch(true);
      return;
    }
    if (confirm(`Exit match on Board ${bid}?`)) {
      exitMatch(false);
    }
  });

  // Dataset commit retry queue (persisted in localStorage)

const PENDING_COMMITS_KEY = "darts_pending_dataset_commits";
let isFlushingCommits = false;
let datasetOpChain = Promise.resolve();

function getPendingCommits() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PENDING_COMMITS_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function savePendingCommits(queue) {
  try {
    localStorage.setItem(PENDING_COMMITS_KEY, JSON.stringify(queue));
  } catch (e) {}
}

async function _flushPendingCommitsNow() {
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

function flushPendingCommits() {
  datasetOpChain = datasetOpChain.then(() => _flushPendingCommitsNow()).catch(() => {});
  return datasetOpChain;
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => flushPendingCommits());
  setTimeout(flushPendingCommits, 1000);
}

App.commitVisitToDataset = function(visitRecord, match, boardId = null) {
  if (!visitRecord || !match) return;
  const bid = String(boardId || App.focusedBoardId || "1");
  const payload = {
    boardId: bid,
    visitKey: visitRecord.visitKey,
    matchId: match.id,
    legIndex: visitRecord.legIndex || match.currentLegIndex,
    visitNumber: visitRecord.visitNumber || 1,
    player: (match.players && match.players[visitRecord.playerIndex]) || (visitRecord.playerIndex === 0 ? match.player1 : match.player2),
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
  if (App.boards && App.boards[bid] && App.boards[bid].camera) {
    App.boards[bid].camera.capturedDarts = 0;
    App.boards[bid].camera.thumbs = [null, null, null];
    App.boards[bid].camera.visitKey = match ? match.getActiveVisitKey() : "";
  }
  if (bid === (App.focusedBoardId || "1")) App.lastCameraCapturedDarts = 0;

  const queue = getPendingCommits();
  if (!queue.some(q => q.visitKey === payload.visitKey)) {
    queue.push(payload);
    savePendingCommits(queue);
  }
  flushPendingCommits();
};

App.undoVisitFromDataset = function(visitKey, boardId = null) {
  if (!visitKey) return;
  const bid = String(boardId || App.focusedBoardId || "1");
  const queue = getPendingCommits().filter(q => q.visitKey !== visitKey);
  savePendingCommits(queue);
  const base = (App.sync && App.sync.serverBase) || "";
  datasetOpChain = datasetOpChain.then(() => fetch(`${base}/api/dataset/undo_visit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ visitKey, boardId: bid })
  })).catch(() => {});
};

  document.getElementById("btn-undo-turn").addEventListener("click", () => {
    const bid = App.focusedBoardId || "1";
    const board = App.getBoard ? App.getBoard(bid) : null;
    const match = board ? board.match : App.activeMatch;
    if (!match) return;
    App.handleBoardAction(bid, { type: "UNDO", matchId: match.id, historyLength: match.history.length });
  });

  const p1Box = document.getElementById("scorer-p1-box");
  const p2Box = document.getElementById("scorer-p2-box");
  if (p1Box && p2Box) {
    p1Box.addEventListener("click", () => {
      const bid = App.focusedBoardId || "1";
      const match = App.getBoard ? App.getBoard(bid).match : App.activeMatch;
      if (match && match.setStartingPlayer(0)) {
        if (App.updateMatchInfoBadge) App.updateMatchInfoBadge(match);
        if (App.commitBoardUpdate) App.commitBoardUpdate(bid);
        else App.renderScorer();
      }
    });
    p2Box.addEventListener("click", () => {
      const bid = App.focusedBoardId || "1";
      const match = App.getBoard ? App.getBoard(bid).match : App.activeMatch;
      if (match && match.setStartingPlayer(1)) {
        if (App.updateMatchInfoBadge) App.updateMatchInfoBadge(match);
        if (App.commitBoardUpdate) App.commitBoardUpdate(bid);
        else App.renderScorer();
      }
    });
  }

  // --- Remote phone action handler ---
  if (App.sync) {
    App.sync.onCamera(App.updateCameraBadge);
    App.sync.onAction((action) => {
      if (!action) return;
      const bid = String(action.boardId || App.focusedBoardId || "1");
      App.handleBoardAction(bid, action);
    });
  }

  const btnClearCam = document.getElementById("scorer-btn-clear-cam");
  if (btnClearCam) {
    btnClearCam.addEventListener("click", () => App.discardStagedDart(null, App.focusedBoardId || "1"));
  }

  // --- Connect Phone Modal ---
  const btnConnectPhone = document.getElementById("btn-open-connect-phone");
  if (btnConnectPhone && App.openConnectPhoneModal) {
    btnConnectPhone.addEventListener("click", () => App.openConnectPhoneModal(App.focusedBoardId || "1", "remote"));
  }
};

App.handleBoardAction = function(boardId, action) {
  if (!action) return false;
  const bid = String(boardId || action.boardId || App.focusedBoardId || "1");
  const board = App.getBoard ? App.getBoard(bid) : null;
  const match = board ? board.match : App.activeMatch;
  if (!match) return false;

  if (action.matchId && action.matchId !== match.id) return false;
  const isFocused = (bid === (App.focusedBoardId || "1"));
  const scorerEl = typeof document !== "undefined" ? document.getElementById("view-scorer") : null;
  const scorerVisible = Boolean(scorerEl && scorerEl.style.display !== "none");

  if (action.type === "VISIT") {
    if (typeof action.historyLength === "number" && action.historyLength !== match.history.length) return false;
    if (match.isBullOffDue && match.isBullOffDue()) return false;
    if (match.isFinished) return false;

    if (App._pendingDoubleContext && App._pendingDoubleContext.boardId === bid && typeof App.closeDoubleAttemptsModal === "function") {
      App.closeDoubleAttemptsModal();
    }

    if (action.dartBreakdown && action.dartBreakdown.length > 0) {
      match.recordVisit({
        score: action.score,
        dartsCount: action.dartsCount,
        doubleAttempts: action.doubleAttempts,
        dartBreakdown: action.dartBreakdown,
        bust: action.bust
      });
    } else {
      const enteredVal = typeof action.enteredScore === "number" ? action.enteredScore : (action.score || 0);
      match.recordVisit({
        score: enteredVal,
        dartsCount: action.dartsCount || 3,
        doubleAttempts: action.doubleAttempts || 0,
        bust: Boolean(action.bust)
      });
    }
    const lastVisit = match.history.length > 0 ? match.history[match.history.length - 1].visit : null;
    if (lastVisit && App.commitVisitToDataset) App.commitVisitToDataset(lastVisit, match, bid);

    if (isFocused && scorerVisible) {
      if (App.resetKeypad) App.resetKeypad();
      const numInput = document.getElementById("input-numeric-score");
      if (numInput) numInput.value = "";
    }
    if (App.commitBoardUpdate) App.commitBoardUpdate(bid);
    return true;
  }

  if (action.type === "UNDO") {
    if (typeof action.historyLength === "number" && action.historyLength !== match.history.length) return false;
    if (!match.undo()) return false;
    if (board) board.bullOffThrows = [];
    if (match.lastUndoneVisitKey && App.undoVisitFromDataset) {
      App.undoVisitFromDataset(match.lastUndoneVisitKey, bid);
    }
    if (App._pendingDoubleContext && App._pendingDoubleContext.boardId === bid && typeof App.closeDoubleAttemptsModal === "function") {
      App.closeDoubleAttemptsModal();
    }
    if (isFocused && scorerVisible) {
      const modalFinish = document.getElementById("modal-match-finish");
      if (modalFinish) modalFinish.style.display = "none";
      const modalBo = document.getElementById("modal-bull-off");
      if (modalBo) modalBo.style.display = "none";
      if (App.resetKeypad) App.resetKeypad();
    }
    if (App.commitBoardUpdate) App.commitBoardUpdate(bid);
    return true;
  }

  if (action.type === "SET_STARTER") {
    if (typeof action.historyLength === "number" && action.historyLength !== match.history.length) return false;
    if (!match.setStartingPlayer(action.playerIndex)) return false;
    if (isFocused && App.updateMatchInfoBadge) App.updateMatchInfoBadge(match);
    if (App.commitBoardUpdate) App.commitBoardUpdate(bid);
    return true;
  }

  if (action.type === "BULL_OFF_THROW") {
    if (!match.isBullOffDue || !match.isBullOffDue()) return false;
    if (typeof action.legIndex === "number" && action.legIndex !== match.currentLegIndex) return false;
    const pIdx = typeof action.playerIndex === "number"
      ? action.playerIndex
      : (action.player === "p2" ? 1 : 0);
    if (App.setBullOffThrow) App.setBullOffThrow(pIdx, action.val, bid);
    return true;
  }

  if (action.type === "BULL_OFF_RESOLVE") {
    if (!match.isBullOffDue || !match.isBullOffDue()) return false;
    if (typeof action.legIndex === "number" && action.legIndex !== match.currentLegIndex) return false;
    if (App.resolveBullOffWinner) App.resolveBullOffWinner(action.winnerIndex, action.decideEntireMatch, bid);
    return true;
  }

  if (action.type === "FINISH_OK") {
    if (!match.isFinished) return false;
    if (App.confirmFinishBoard) App.confirmFinishBoard(bid);
    return true;
  }
  return false;
};
