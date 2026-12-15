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

App._plotSeq = 0;

App.renderMatchLinePlot = function(containerEl, matchData) {
  if (!containerEl) return;
  const esc = App.escapeHtml;
  const throwsAll = Array.isArray(matchData && matchData.throws) ? matchData.throws : [];
  const p1Name = (matchData && matchData.player1) || "Player 1";
  const p2Name = (matchData && matchData.player2) || "Player 2";
  const startingScore = (matchData && matchData.startingScore) || 501;
  const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

  if (throwsAll.length === 0) {
    containerEl.innerHTML = `<div class="lineplot-empty">No throw-by-throw data recorded for this match.</div>`;
    return;
  }

  const getPalette = () => {
    const isLight = Boolean(document.documentElement && document.documentElement.dataset && document.documentElement.dataset.theme === "light");
    return isLight
      ? {
          c1: "#d93025", c2: "#1f8a3b", bust: "#d93025",
          bg: "#f4faf5", grid: "rgba(19,36,24,0.11)", divider: "rgba(19,36,24,0.24)",
          tick: "#4b6653", axis: "#4b6653", dotStroke: "#ffffff",
          zone140: "rgba(217,48,37,0.08)", zone100: "rgba(31,138,59,0.08)"
        }
      : {
          c1: "#f2b84b", c2: "#3fb68b", bust: "#f85149",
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
    const C1 = pal.c1, C2 = pal.c2;
    const filtered = selectedLeg === "all" ? throwsAll : throwsAll.filter(t => t.legIndex === selectedLeg);
    const p1Pts = [], p2Pts = [], p1Rem = [], p2Rem = [], legDividers = [];
    let c1 = 0, c2 = 0, lastLegSeen = null;

    filtered.forEach(t => {
      const detail = Array.isArray(t.dartBreakdown) ? t.dartBreakdown.map(d => d.label).join(", ") : "";
      const isP1 = t.playerIndex === 0;
      if (isP1) c1++; else c2++;
      if (selectedLeg === "all" && lastLegSeen !== null && t.legIndex !== lastLegSeen &&
          !legDividers.some(d => d.leg === t.legIndex)) {
        legDividers.push({ x: Math.max(c1, c2), leg: t.legIndex });
      }
      const x = isP1 ? c1 : c2;
      const base = { x, score: t.score, left: t.scoreLeft, bust: t.bust, legIndex: t.legIndex, legWon: t.legWon, player: isP1 ? p1Name : p2Name, detail };
      (isP1 ? p1Pts : p2Pts).push({ ...base, y: t.score });
      (isP1 ? p1Rem : p2Rem).push({ ...base, y: t.scoreLeft });
      lastLegSeen = t.legIndex;
    });

    const xMax = Math.max(1, c1, c2);
    const remTicks = [0, 0.25, 0.5, 0.75, 1].map(f => Math.round(startingScore * f));
    const stat = (pts) => {
      const ok = pts.filter(p => !p.bust);
      const avg = pts.length ? ok.reduce((a, p) => a + p.y, 0) / pts.length : 0;
      const best = ok.reduce((m, p) => Math.max(m, p.y), 0);
      return { avg: avg.toFixed(1), best, busts: pts.length - ok.length };
    };
    const a1 = stat(p1Pts), a2 = stat(p2Pts);
    const chip = (name, color, s) => `<span class="lineplot-chip" style="border-color:${color}55;">
        <i style="background:${color};"></i><b>${esc(name)}</b>
        <em>avg ${s.avg}/visit</em><em>best ${s.best}</em>${s.busts ? `<em class="bust">${s.busts} bust</em>` : ""}</span>`;
    const legFilterHtml = legNums.length > 1
      ? `<div class="lineplot-leg-filter">
          <button type="button" class="btn btn-sm ${selectedLeg === "all" ? "btn-gold" : "btn-secondary"}" data-leg="all">All legs</button>
          ${legNums.map(l => `<button type="button" class="btn btn-sm ${selectedLeg === l ? "btn-gold" : "btn-secondary"}" data-leg="${l}">Leg ${l}</button>`).join("")}
         </div>` : "";

    containerEl.innerHTML = `
      <div class="lineplot-header">
        <div class="lineplot-legend">${chip(p1Name, C1, a1)}${chip(p2Name, C2, a2)}</div>
        ${legFilterHtml}
      </div>
      <div class="lineplot-grid">
        ${buildSvg("Points scored per visit", "points", 180, [0, 60, 100, 140, 180], [{ color: C1, points: p1Pts }, { color: C2, points: p2Pts }], xMax, legDividers, pal)}
        ${buildSvg("Score remaining (countdown)", "remaining", startingScore, remTicks, [{ color: C1, points: p1Rem }, { color: C2, points: p2Rem }], xMax, legDividers, pal)}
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
  const p1 = matchData.player1 || "Player 1";
  const p2 = matchData.player2 || "Player 2";
  const s1 = matchData.p1Stats || {};
  const s2 = matchData.p2Stats || {};
  const throwsList = Array.isArray(matchData.throws) ? matchData.throws : [];
  const ts = matchData.timestamp ? new Date(matchData.timestamp).toISOString() : new Date().toISOString();

  const lines = [
    ["Match", `${p1} vs ${p2}`, "Score", `${matchData.legsP1 ?? 0} - ${matchData.legsP2 ?? 0}`, "Winner", matchData.winner || "", "Rules", `${matchData.startingScore || 501} ${matchData.doubleOut !== false ? "Double Out" : "Single Out"}`, "Played At", ts].map(esc).join(","),
    "",
    "=== MATCH STATS ===",
    ["Player", "Legs Won", "Legs Lost", "3-Dart Avg", "First-9 Avg", "Checkout %", "Doubles Hit", "Doubles Attempted", "180s", "140+", "100+", "60+", "Highest Visit", "Highest Checkout", "Best Leg (Darts)", "Busts", "Total Score", "Total Darts"].map(esc).join(","),
    [p1, matchData.legsP1 ?? s1.legsWon ?? 0, matchData.legsP2 ?? s1.legsLost ?? 0, s1.threeDartAvg || 0, s1.first9Avg || 0, `${s1.checkoutPct || 0}%`, s1.doubleHits || 0, s1.doubleAttempts || 0, s1.count180 || 0, s1.count140 || 0, s1.count100 || 0, s1.count60 || 0, s1.highestVisit || 0, s1.highestCheckout || 0, s1.bestLegDarts || "-", s1.bustCount || 0, s1.totalScore || 0, s1.totalDarts || 0].map(esc).join(","),
    [p2, matchData.legsP2 ?? s2.legsWon ?? 0, matchData.legsP1 ?? s2.legsLost ?? 0, s2.threeDartAvg || 0, s2.first9Avg || 0, `${s2.checkoutPct || 0}%`, s2.doubleHits || 0, s2.doubleAttempts || 0, s2.count180 || 0, s2.count140 || 0, s2.count100 || 0, s2.count60 || 0, s2.highestVisit || 0, s2.highestCheckout || 0, s2.bestLegDarts || "-", s2.bustCount || 0, s2.totalScore || 0, s2.totalDarts || 0].map(esc).join(","),
    "",
    "=== THROWS ===",
    ["Leg", "Visit #", "Player", "Score", "Score Before", "Remaining", "Darts", "Doubles Attempted", "Double Hit", "Bust", "Leg Won", "Dart Breakdown"].map(esc).join(",")
  ];
  throwsList.forEach(t => {
    const detail = Array.isArray(t.dartBreakdown) ? t.dartBreakdown.map(d => d.label).join(" ") : "";
    lines.push([t.legIndex, t.visitNumber, t.player, t.score, t.scoreBefore, t.scoreLeft, t.dartsCount, t.doubleAttempts || 0, t.doubleHit || 0, t.bust ? "YES" : "NO", t.legWon ? "YES" : "NO", detail].map(esc).join(","));
  });
  return lines.join("\r\n");
};

App.getMatchFileStem = function(matchData) {
  const clean = (s) => String(s || "player").trim().replace(/[^a-zA-Z0-9_-]+/g, "_");
  return `${clean(matchData.player1)}_vs_${clean(matchData.player2)}`;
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

  const p1 = (matchData && matchData.player1) || "Player 1";
  const p2 = (matchData && matchData.player2) || "Player 2";
  const scoreStr = (matchData && typeof matchData.legsP1 === "number") ? ` (${matchData.legsP1} - ${matchData.legsP2})` : "";
  ctx.fillStyle = isLight ? "#132418" : "#f0f6fc";
  ctx.font = "bold 15px system-ui, -apple-system, sans-serif";
  ctx.fillText(`${p1} vs ${p2}${scoreStr}`, pad, 24);

  ctx.fillStyle = isLight ? "#d93025" : "#f2b84b";
  ctx.beginPath(); ctx.arc(pad + 6, 40, 5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = isLight ? "#132418" : "#c9d1d9";
  ctx.font = "12px system-ui, -apple-system, sans-serif";
  ctx.fillText(p1, pad + 16, 44);
  const p1Width = ctx.measureText(p1).width;

  const p2X = pad + 32 + p1Width;
  ctx.fillStyle = isLight ? "#1f8a3b" : "#3fb68b";
  ctx.beginPath(); ctx.arc(p2X + 6, 40, 5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = isLight ? "#132418" : "#c9d1d9";
  ctx.fillText(p2, p2X + 16, 44);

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

App.saveRecentMatchHistory = function(match) {
  if (!match || !match.isFinished || match._savedToRecentHistory) return;
  try {
    const key = "darts_recent_matches";
    const list = App.getRecentMatchHistory();
    const entry = {
      id: match.id,
      matchId: match.id,
      stage: App.currentTournamentMatch ? (App.currentTournamentMatch.stage || "tournament") : "quick",
      stageName: App.currentTournamentMatch ? (App.currentTournamentMatch.stageName || "Tournament") : "Quick Match",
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

  const matchSnapshot = {
    id: state.id,
    timestamp: Date.now(),
    player1: state.player1,
    player2: state.player2,
    startingScore: state.startingScore,
    doubleOut: state.doubleOut,
    legsP1: state.legsP1,
    legsP2: state.legsP2,
    winner: state.winner,
    p1Stats: s1,
    p2Stats: s2,
    throws: App.activeMatch ? App.activeMatch.getMatchThrows() : []
  };

  const chartEl = document.getElementById("modal-match-finish-chart");
  if (chartEl) {
    App.renderMatchLinePlot(chartEl, matchSnapshot);
  }
  const btnCsv = document.getElementById("btn-finish-save-csv");
  const btnJson = document.getElementById("btn-finish-save-json");
  const btnPlot = document.getElementById("btn-finish-save-plot");
  if (btnCsv) btnCsv.onclick = () => App.downloadMatchCSV(matchSnapshot);
  if (btnJson) btnJson.onclick = () => App.downloadMatchJSON(matchSnapshot);
  if (btnPlot) btnPlot.onclick = () => App.downloadPlotPNG(chartEl, matchSnapshot);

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
