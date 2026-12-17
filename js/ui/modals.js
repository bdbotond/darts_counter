// Modals controller (Tournament Match Setup, Bull-off, Mid-Tournament Stats)
window.App = window.App || {};

App.pendingTournamentMatch = null;
let boThrows = [];

App.closeTournamentMatchSetup = function() {
  document.getElementById("modal-tourney-match-setup").style.display = "none";
  App.pendingTournamentMatch = null;
};

App.promptMatchStarter = function(config, options = {}) {
  const modal = document.getElementById("modal-match-starter");
  const targetBoardId = String(options.boardId || App.findFirstFreeBoard?.() || App.focusedBoardId || "1");
  const tournamentMatch = options.tournamentMatch !== undefined ? options.tournamentMatch : null;
  const allowStay = Boolean(options.allowStayOnDashboard);

  if (!modal) {
    if (App.startMatchOnBoard) {
      App.startMatchOnBoard(targetBoardId, config, tournamentMatch, { stayOnDashboard: false });
    } else {
      App.startMatch(config);
    }
    return;
  }

  const players = App.getMatchPlayers(config);
  const listEl = document.getElementById("starter-players-list");
  const rndBtn = document.getElementById("btn-starter-random");
  const closeBtn = document.getElementById("btn-starter-close");
  const stayWrap = document.getElementById("starter-stay-wrap");
  const stayCheckbox = document.getElementById("starter-stay-on-dashboard");

  if (stayWrap && stayCheckbox) {
    stayWrap.style.display = allowStay ? "flex" : "none";
    stayCheckbox.checked = allowStay;
  }

  if (rndBtn) {
    rndBtn.disabled = false;
    rndBtn.textContent = "🎲 Coin Toss / Random";
  }

  let tossTimer = null;

  const choose = (idx) => {
    clearTimeout(tossTimer);
    tossTimer = null;
    if (rndBtn) {
      rndBtn.disabled = false;
      rndBtn.textContent = "🎲 Coin Toss / Random";
    }
    config.startingPlayer = idx;
    modal.style.display = "none";
    const stayOnDashboard = Boolean(allowStay && stayCheckbox && stayCheckbox.checked);
    if (App.startMatchOnBoard) {
      App.startMatchOnBoard(targetBoardId, config, tournamentMatch, { stayOnDashboard });
    } else {
      App.startMatch(config);
    }
  };

  if (listEl) {
    listEl.innerHTML = "";
    players.forEach((name, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-primary btn-lg";
      btn.style.fontSize = "1.1rem";
      btn.style.padding = "0.85rem";
      btn.textContent = `🎯 ${name} Starts`;
      btn.onclick = () => choose(idx);
      listEl.appendChild(btn);
    });
  }

  if (rndBtn) {
    rndBtn.onclick = () => {
      rndBtn.textContent = "Picking random starter...";
      rndBtn.disabled = true;
      clearTimeout(tossTimer);
      tossTimer = setTimeout(() => {
        rndBtn.disabled = false;
        rndBtn.textContent = "🎲 Coin Toss / Random";
        const picked = Math.floor(Math.random() * players.length);
        choose(picked);
      }, 300);
    };
  }

  if (closeBtn) {
    closeBtn.onclick = () => {
      clearTimeout(tossTimer);
      tossTimer = null;
      if (rndBtn) {
        rndBtn.disabled = false;
        rndBtn.textContent = "🎲 Coin Toss / Random";
      }
      modal.style.display = "none";
    };
  }

  modal.style.display = "flex";
};

App.launchTournamentFixture = function(matchId) {
  if (!App.activeTournament) return;
  const match = App.activeTournament.findMatch(matchId);
  if (!match) return;
  if (match.stage === "group" && App.activeTournament.status !== "groups") return;
  if (!match.player1 || !match.player2 || match.player1 === "BYE" || match.player2 === "BYE") return;

  const liveBoardId = App.findBoardByTournamentMatch ? App.findBoardByTournamentMatch(matchId) : null;
  if (liveBoardId) {
    App.focusBoard(liveBoardId, true);
    return;
  }

  App.pendingTournamentMatch = match;
  const ms = App.activeTournament.matchSettings || {};

  document.getElementById("tms-players").textContent = `${match.player1} vs ${match.player2}`;
  document.getElementById("tms-game-type").value = `${ms.startingScore || 501}`;
  document.getElementById("tms-legs-to-win").value = ms.legsToWin || 2;
  document.getElementById("tms-out-mode").value = ms.doubleOut !== false ? "double" : "single";
  document.getElementById("tms-track-doubles").checked = ms.trackDoubles !== false;

  const boardSelect = document.getElementById("tms-board-select");
  if (boardSelect && App.getBoardIds) {
    boardSelect.innerHTML = "";
    let firstFree = null;
    App.getBoardIds().forEach(bid => {
      const b = App.boards[bid];
      const opt = document.createElement("option");
      opt.value = bid;
      if (b && b.match) {
        const p = App.getMatchPlayers(b.match);
        opt.textContent = `Board ${bid} (Busy: ${p[0]} vs ${p[1]})`;
        opt.disabled = true;
      } else {
        opt.textContent = `Board ${bid} (Free)`;
        if (!firstFree) firstFree = bid;
      }
      boardSelect.appendChild(opt);
    });
    if (firstFree) boardSelect.value = firstFree;
  }

  const conflictEl = document.getElementById("tms-conflict-warning");
  if (conflictEl && App.findBusyPlayers) {
    const busy = App.findBusyPlayers([match.player1, match.player2]);
    if (busy.length > 0) {
      conflictEl.textContent = "⚠️ " + busy.map(x => `${x.player} is currently playing on Board ${x.boardId}`).join(" • ");
      conflictEl.style.display = "block";
    } else {
      conflictEl.style.display = "none";
      conflictEl.textContent = "";
    }
  }

  const tmsBullToggle = document.getElementById("tms-bull-off-toggle");
  const tmsBullConfig = document.getElementById("tms-bull-off-config");
  const hasBullOff = (ms.bullOffAfterRounds || 0) > 0;
  if (tmsBullToggle) {
    tmsBullToggle.checked = hasBullOff;
    tmsBullConfig.style.display = hasBullOff ? "flex" : "none";
    document.getElementById("tms-bull-off-rounds").value = ms.bullOffAfterRounds || 15;
  }

  document.getElementById("tms-manual-p1-label").textContent = `${match.player1} Legs:`;
  document.getElementById("tms-manual-p2-label").textContent = `${match.player2} Legs:`;
  document.getElementById("tms-opt-p1").textContent = match.player1;
  document.getElementById("tms-opt-p2").textContent = match.player2;

  document.getElementById("tms-manual-legs-p1").value = match.isFinished ? match.legsP1 : 0;
  document.getElementById("tms-manual-legs-p2").value = match.isFinished ? match.legsP2 : 0;
  if (match.isFinished) {
    document.getElementById("tms-manual-winner").value = (match.winner === match.player1 ? "p1" : (match.winner === match.player2 ? "p2" : (match.winner === "Draw" ? "draw" : "auto")));
  } else {
    document.getElementById("tms-manual-winner").value = "auto";
  }
  const optDraw = document.getElementById("tms-opt-draw");
  if (optDraw) {
    optDraw.style.display = (match.stage === "group" || !match.stage) ? "block" : "none";
  }

  document.getElementById("modal-tourney-match-setup").style.display = "flex";
};

App.openBullOffModal = function(boardId = null) {
  const bid = String(boardId || App.focusedBoardId || "1");
  const board = App.getBoard ? App.getBoard(bid) : null;
  const match = board ? board.match : App.activeMatch;
  if (!match) return;
  const modal = document.getElementById("modal-bull-off");
  const players = App.getMatchPlayers(match);
  const legs = App.getMatchLegs(match);
  document.getElementById("bo-rounds-count").textContent = match.bullOffAfterRounds;

  if (board && (!Array.isArray(board.bullOffThrows) || board.bullOffThrows.length !== players.length)) {
    board.bullOffThrows = new Array(players.length).fill(null);
  }
  const throwsArr = board ? board.bullOffThrows : (boThrows.length === players.length ? boThrows : new Array(players.length).fill(null));

  const gridEl = document.getElementById("bo-players-grid");
  const actionsEl = document.getElementById("bo-actions-row");

  if (gridEl) {
    gridEl.innerHTML = "";
    players.forEach((name, idx) => {
      const val = throwsArr[idx];
      const card = document.createElement("div");
      card.className = "bo-player-card";
      card.innerHTML = `
        <h4 style="font-size: 1.1rem; margin-bottom: 0.65rem;">${App.escapeHtml(name)}</h4>
        <div style="display: flex; flex-direction: column; gap: 0.45rem;">
          <button type="button" class="btn btn-secondary bo-throw-btn ${val === 0 ? "selected btn-gold" : ""}" data-pidx="${idx}" data-val="0">Miss (0)</button>
          <button type="button" class="btn btn-secondary bo-throw-btn ${val === 25 ? "selected btn-gold" : ""}" data-pidx="${idx}" data-val="25">Outer Bull (25)</button>
          <button type="button" class="btn btn-secondary bo-throw-btn ${val === 50 ? "selected btn-gold" : ""}" data-pidx="${idx}" data-val="50">Bullseye (50)</button>
        </div>
        <div style="margin-top: 0.65rem; font-weight: 700; color: var(--accent-gold);">Throw: <span id="bo-val-${idx}">${val === 50 ? "Bullseye (50)" : (val === 25 ? "Outer Bull (25)" : (val === 0 ? "Miss (0)" : "-"))}</span></div>
      `;
      card.querySelectorAll(".bo-throw-btn").forEach(btn => {
        btn.addEventListener("click", () => {
          App.setBullOffThrow(idx, parseInt(btn.dataset.val, 10), bid);
        });
      });
      gridEl.appendChild(card);
    });
  }

  if (actionsEl) {
    actionsEl.innerHTML = "";
    players.forEach((name, idx) => {
      const isDeciding = ((legs[idx] || 0) + 1 >= match.legsToWin) || (match.legsToWin === 1);
      if (!isDeciding) {
        const legBtn = document.createElement("button");
        legBtn.type = "button";
        legBtn.className = "btn btn-primary bo-award-leg-btn";
        legBtn.dataset.pidx = String(idx);
        legBtn.textContent = `Award Leg to ${name}`;
        legBtn.addEventListener("click", () => App.resolveBullOffWinner(idx, false, bid));
        actionsEl.appendChild(legBtn);
      }
      const matchBtn = document.createElement("button");
      matchBtn.type = "button";
      matchBtn.className = "btn btn-gold bo-award-match-btn";
      matchBtn.dataset.pidx = String(idx);
      matchBtn.textContent = `🏆 Award Match to ${name}`;
      matchBtn.addEventListener("click", () => App.resolveBullOffWinner(idx, true, bid));
      actionsEl.appendChild(matchBtn);
    });

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "btn btn-secondary";
    resetBtn.textContent = "Reset Throws";
    resetBtn.addEventListener("click", () => App.resetBullOffThrows(bid));
    actionsEl.appendChild(resetBtn);

    if (match.history && match.history.length > 0) {
      const undoBtn = document.createElement("button");
      undoBtn.type = "button";
      undoBtn.className = "btn btn-secondary";
      undoBtn.textContent = "↩ Undo Last Visit";
      undoBtn.addEventListener("click", () => {
        if (App.handleBoardAction) {
          App.handleBoardAction(bid, { type: "UNDO", matchId: match.id, historyLength: match.history.length });
        }
      });
      actionsEl.appendChild(undoBtn);
    }

    const exitBtn = document.createElement("button");
    exitBtn.type = "button";
    exitBtn.className = "btn btn-secondary";
    exitBtn.textContent = "Exit Match";
    exitBtn.addEventListener("click", () => {
      if (confirm(`Exit match on Board ${bid}?`)) {
        modal.style.display = "none";
        if (App.exitBoardMatch) App.exitBoardMatch(bid, false);
        else if (App.exitMatch) App.exitMatch(false);
      }
    });
    actionsEl.appendChild(exitBtn);
  }

  App.evaluateBullOff(bid);
  modal.style.display = "flex";
};

App.setBullOffThrow = function(pIdx, val, boardId = null) {
  const bid = String(boardId || App.focusedBoardId || "1");
  const board = App.getBoard ? App.getBoard(bid) : null;
  const match = board ? board.match : App.activeMatch;
  if (!match) return;
  const players = App.getMatchPlayers(match);
  if (pIdx < 0 || pIdx >= players.length) return;
  if (board) {
    if (!Array.isArray(board.bullOffThrows) || board.bullOffThrows.length !== players.length) {
      board.bullOffThrows = new Array(players.length).fill(null);
    }
    board.bullOffThrows[pIdx] = val;
  } else {
    if (boThrows.length !== players.length) boThrows = new Array(players.length).fill(null);
    boThrows[pIdx] = val;
  }

  if (typeof document !== "undefined" && bid === (App.focusedBoardId || "1")) {
    document.querySelectorAll(`.bo-throw-btn[data-pidx="${pIdx}"]`).forEach(b => {
      const matchVal = parseInt(b.dataset.val, 10) === val;
      b.classList.toggle("selected", matchVal);
      b.classList.toggle("btn-gold", matchVal);
    });
    const valEl = document.getElementById(`bo-val-${pIdx}`);
    if (valEl) {
      valEl.textContent = val === 50 ? "Bullseye (50)" : (val === 25 ? "Outer Bull (25)" : "Miss (0)");
    }
    App.evaluateBullOff(bid);
  }
  if (App.saveActiveBoardsToStorage) App.saveActiveBoardsToStorage();
  if (App.broadcastBoardState) App.broadcastBoardState(bid);
};

App.resetBullOffThrows = function(boardId = null) {
  const bid = String(boardId || App.focusedBoardId || "1");
  const board = App.getBoard ? App.getBoard(bid) : null;
  const match = board ? board.match : App.activeMatch;
  const players = match ? App.getMatchPlayers(match) : ["Player 1", "Player 2"];
  if (board) board.bullOffThrows = new Array(players.length).fill(null);
  boThrows = new Array(players.length).fill(null);
  if (typeof document !== "undefined" && bid === (App.focusedBoardId || "1")) {
    players.forEach((_, idx) => {
      const valEl = document.getElementById(`bo-val-${idx}`);
      if (valEl) valEl.textContent = "-";
    });
    const msg = document.getElementById("bo-status-msg");
    if (msg) msg.textContent = "Record each player's throw at the Bull:";
    document.querySelectorAll(".bo-throw-btn").forEach(b => b.classList.remove("selected", "btn-gold"));
    document.querySelectorAll(".bo-award-leg-btn").forEach(b => b.classList.remove("btn-gold"));
  }
  if (App.saveActiveBoardsToStorage) App.saveActiveBoardsToStorage();
  if (App.broadcastBoardState) App.broadcastBoardState(bid);
};

App.evaluateBullOff = function(boardId = null) {
  if (typeof document === "undefined") return;
  const bid = String(boardId || App.focusedBoardId || "1");
  if (bid !== (App.focusedBoardId || "1")) return;
  const msg = document.getElementById("bo-status-msg");
  const board = App.getBoard ? App.getBoard(bid) : null;
  const match = board ? board.match : App.activeMatch;
  if (!msg || !match) return;
  const players = App.getMatchPlayers(match);
  const throwsArr = board ? board.bullOffThrows : boThrows;
  document.querySelectorAll(".bo-award-leg-btn").forEach(b => b.classList.remove("btn-gold"));

  if (!Array.isArray(throwsArr) || throwsArr.length !== players.length || throwsArr.some(v => v === null || v === undefined)) {
    msg.textContent = "Throw for all players to determine result:";
    return;
  }

  const maxVal = Math.max(...throwsArr);
  const winners = [];
  throwsArr.forEach((v, i) => { if (v === maxVal) winners.push(i); });

  if (winners.length === 1) {
    const wIdx = winners[0];
    msg.innerHTML = `🏆 <strong style="color:var(--accent-gold);">${App.escapeHtml(players[wIdx])}</strong> won the Bull-off!`;
    const legBtn = document.querySelector(`.bo-award-leg-btn[data-pidx="${wIdx}"]`);
    if (legBtn) legBtn.classList.add("btn-gold");
  } else {
    const tiedNames = winners.map(i => App.escapeHtml(players[i])).join(", ");
    msg.innerHTML = `⚖️ <strong>Tie (${maxVal} pts: ${tiedNames})!</strong> Re-throw, or pick who was closer.`;
  }
};

App.resolveBullOffWinner = function(winnerIndex, decideEntireMatch = false, boardId = null) {
  const bid = String(boardId || App.focusedBoardId || "1");
  const board = App.getBoard ? App.getBoard(bid) : null;
  const match = board ? board.match : App.activeMatch;
  if (!match) return;
  if (typeof document !== "undefined" && bid === (App.focusedBoardId || "1")) {
    const modal = document.getElementById("modal-bull-off");
    if (modal) modal.style.display = "none";
  }
  if (board) board.bullOffThrows = [];
  match.resolveBullOff(winnerIndex, decideEntireMatch);
  if (App.commitBoardUpdate) App.commitBoardUpdate(bid);
  else App.renderScorer();
};

App.renderMatchStatsListAndDetail = function(matches, focusMatchId = null) {
  const esc = App.escapeHtml;
  const listEl = document.getElementById("stats-match-list");
  const detailEl = document.getElementById("stats-match-detail");

  let selectedId = (focusMatchId && matches.some(m => (m.matchId || m.id) === focusMatchId))
    ? focusMatchId
    : (matches.length > 0 ? (matches[matches.length - 1].matchId || matches[matches.length - 1].id) : null);

  function renderMatchDetail(matchId) {
    selectedId = matchId;
    if (listEl) {
      listEl.querySelectorAll(".stats-match-item").forEach(el => {
        el.classList.toggle("active", el.dataset.matchId === matchId);
      });
    }
    if (!detailEl) return;
    const m = matches.find(x => (x.matchId || x.id) === matchId);
    if (!m) {
      detailEl.innerHTML = `<div class="lineplot-empty">No completed matches recorded yet. Play a match to inspect stats, plots, and saved throws.</div>`;
      return;
    }
    const players = App.getMatchPlayers(m);
    const legs = App.getMatchLegs(m);
    const statsList = App.getMatchPlayerStats(m);
    const throwsList = Array.isArray(m.throws) ? m.throws : [];
    const isLight = Boolean(document.documentElement && document.documentElement.dataset && document.documentElement.dataset.theme === "light");
    const colors = App.getPlayerColors(players.length, isLight);

    const metricDefs = [
      ["Legs Won", (s, i) => legs[i] ?? s.legsWon ?? 0],
      ["3-Dart Average", (s) => s.threeDartAvg || 0],
      ["First-9 Average", (s) => s.first9Avg || "-"],
      ["Checkout %", (s) => `${s.checkoutPct || 0}%`],
      ["Doubles (Hit / Att)", (s) => `${s.doubleHits || 0} / ${s.doubleAttempts || 0}`],
      ["180 / 140+ / 100+ / 60+", (s) => `${s.count180 || 0} / ${s.count140 || 0} / ${s.count100 || 0} / ${s.count60 || 0}`],
      ["Highest Visit", (s) => s.highestVisit || "-"],
      ["Highest Checkout", (s) => s.highestCheckout || "-"],
      ["Best Leg (Darts)", (s) => s.bestLegDarts ? `${s.bestLegDarts}d` : "-"],
      ["Busts", (s) => s.bustCount || 0],
      ["Total Darts Thrown", (s) => s.totalDarts || 0]
    ];

    let statsTableHtml = "";
    if (players.length === 2) {
      const s1 = statsList[0] || {};
      const s2 = statsList[1] || {};
      statsTableHtml = `
        <table class="stats-table">
          <thead>
            <tr>
              <th style="width:36%;color:${colors[0]};">${esc(players[0])}</th>
              <th style="text-align:center;">Metric</th>
              <th style="width:36%;text-align:right;color:${colors[1]};">${esc(players[1])}</th>
            </tr>
          </thead>
          <tbody>
            ${metricDefs.map(([label, fn]) => `
              <tr>
                <td><strong>${esc(fn(s1, 0))}</strong></td>
                <td style="text-align:center;color:var(--text-muted);font-size:0.85rem;">${esc(label)}</td>
                <td style="text-align:right;"><strong>${esc(fn(s2, 1))}</strong></td>
              </tr>
            `).join("")}
          </tbody>
        </table>`;
    } else {
      statsTableHtml = `
        <table class="stats-table">
          <thead>
            <tr>
              <th>Metric</th>
              ${players.map((p, i) => `<th style="text-align:right;color:${colors[i]};">${esc(p)}</th>`).join("")}
            </tr>
          </thead>
          <tbody>
            ${metricDefs.map(([label, fn]) => `
              <tr>
                <td style="color:var(--text-muted);font-size:0.85rem;">${esc(label)}</td>
                ${statsList.map((s, i) => `<td style="text-align:right;"><strong>${esc(fn(s || {}, i))}</strong></td>`).join("")}
              </tr>
            `).join("")}
          </tbody>
        </table>`;
    }

    const throwsHtml = throwsList.length > 0
      ? `<div class="throws-log-wrap">
          <table class="stats-table">
            <thead>
              <tr><th>Leg</th><th>Visit</th><th>Player</th><th>Score</th><th>Rem</th><th>Darts</th><th>Dbl</th><th>Detail</th></tr>
            </thead>
            <tbody>
              ${throwsList.map(t => {
                const detail = Array.isArray(t.dartBreakdown) ? t.dartBreakdown.map(d => d.label).join(" ") : "";
                const scoreCell = t.bust
                  ? `<span style="color:var(--accent-red);font-weight:700;">BUST</span>`
                  : (t.legWon ? `<strong style="color:var(--accent-gold);">${t.score} 🏆</strong>` : `<strong>${t.score}</strong>`);
                return `<tr>
                  <td>L${t.legIndex}</td>
                  <td>#${t.visitNumber}</td>
                  <td>${esc(t.player)}</td>
                  <td>${scoreCell}</td>
                  <td>${t.scoreLeft}</td>
                  <td>${t.dartsCount}</td>
                  <td>${t.doubleHit || 0}/${t.doubleAttempts || 0}</td>
                  <td style="color:var(--text-muted);font-size:0.8rem;">${esc(detail || "-")}</td>
                </tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>`
      : `<div class="lineplot-empty" style="margin-top:0.75rem;">No individual throws saved for this match (manual entry).</div>`;

    detailEl.innerHTML = `
      <div class="stats-match-header">
        <div>
          <span class="group-badge">${esc(m.stageName || "Match")}</span>
          <strong style="margin-left:0.5rem;font-size:1.05rem;">${esc(App.formatMatchScoreSummary(m))}</strong>
          <div style="font-size:0.8rem;color:var(--text-muted);margin-top:0.2rem;">
            ${m.startingScore || 501} ${m.doubleOut !== false ? "Double Out" : "Single Out"} • Winner: <strong style="color:var(--accent-gold);">${esc(m.winner || "-")}</strong>
          </div>
        </div>
        <div style="display:flex;gap:0.35rem;flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-match-detail-csv">📥 Save CSV</button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-match-detail-json">💾 Save JSON</button>
          <button type="button" class="btn btn-gold btn-sm" id="btn-match-detail-plot">🖼️ Save Plot (PNG)</button>
        </div>
      </div>
      <div class="table-wrap" style="margin-bottom:1rem;">
        ${statsTableHtml}
      </div>
      <div id="stats-match-chart"></div>
      <h4 style="margin:1rem 0 0.5rem;font-size:0.9rem;color:var(--text-muted);">Saved Throws (${throwsList.length} visits)</h4>
      ${throwsHtml}
    `;

    const chartBox = document.getElementById("stats-match-chart");
    if (chartBox && App.renderMatchLinePlot) {
      App.renderMatchLinePlot(chartBox, m);
    }
    const bCsv = document.getElementById("btn-match-detail-csv");
    const bJson = document.getElementById("btn-match-detail-json");
    const bPlot = document.getElementById("btn-match-detail-plot");
    if (bCsv) bCsv.onclick = () => App.downloadMatchCSV(m);
    if (bJson) bJson.onclick = () => App.downloadMatchJSON(m);
    if (bPlot) bPlot.onclick = () => App.downloadPlotPNG(chartBox, m);
  }

  if (listEl) {
    listEl.innerHTML = "";
    if (matches.length === 0) {
      listEl.innerHTML = `<div style="padding:0.75rem;color:var(--text-muted);font-size:0.85rem;">No completed matches yet.</div>`;
    } else {
      matches.forEach(m => {
        const id = m.matchId || m.id;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "stats-match-item" + (id === selectedId ? " active" : "");
        btn.dataset.matchId = id;
        const tc = Array.isArray(m.throws) ? m.throws.length : 0;
        const mPlayers = App.getMatchPlayers(m);
        const mLegs = App.getMatchLegs(m);
        const labelHtml = mPlayers.length === 2
          ? `${esc(mPlayers[0])} <span style="color:var(--accent-gold);">${mLegs[0]}-${mLegs[1]}</span> ${esc(mPlayers[1])}`
          : `${mPlayers.length}P: ${esc(mPlayers.join(", "))} <span style="color:var(--accent-gold);">🏆 ${esc(m.winner || "-")}</span>`;
        btn.innerHTML = `
          <div style="font-size:0.72rem;color:var(--text-muted);">${esc(m.stageName || "Match")} • ${tc} throws</div>
          <div style="font-weight:700;font-size:0.88rem;">${labelHtml}</div>
        `;
        btn.addEventListener("click", () => renderMatchDetail(id));
        listEl.appendChild(btn);
      });
    }
  }
  renderMatchDetail(selectedId);
};

App.openSavedMatchesModal = function() {
  const titleEl = document.getElementById("modal-stats-title");
  if (titleEl) titleEl.textContent = "📜 Saved Matches, Stats & Plots";
  const tabPlayers = document.getElementById("tab-stats-players");
  const tabMatches = document.getElementById("tab-stats-matches");
  const panelPlayers = document.getElementById("panel-stats-players");
  const panelMatches = document.getElementById("panel-stats-matches");
  if (tabPlayers) tabPlayers.style.display = "none";
  if (tabMatches) { tabMatches.style.display = ""; tabMatches.classList.add("active"); }
  if (panelPlayers) panelPlayers.style.display = "none";
  if (panelMatches) panelMatches.style.display = "block";
  ["btn-modal-export-xlsx", "btn-modal-export-csv", "btn-modal-export-json"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = "none";
  });

  const saved = App.getRecentMatchHistory ? App.getRecentMatchHistory() : [];
  App.renderMatchStatsListAndDetail(saved, saved.length > 0 ? (saved[0].matchId || saved[0].id) : null);
  document.getElementById("modal-stats").style.display = "flex";
};

App.openMidTournamentStats = function(focusMatchId = null) {
  if (!App.activeTournament) return;
  const targetMatchId = typeof focusMatchId === "string" ? focusMatchId : null;
  const esc = App.escapeHtml;

  const titleEl = document.getElementById("modal-stats-title");
  if (titleEl) titleEl.textContent = "📊 Tournament Statistics";
  ["btn-modal-export-xlsx", "btn-modal-export-csv", "btn-modal-export-json"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = "";
  });

  // 1. Player Overview table
  const stats = App.activeTournament.getOverallPlayerStats();
  const tbody = document.getElementById("tbody-player-stats");
  tbody.innerHTML = "";
  const frag = document.createDocumentFragment();
  stats.forEach(s => {
    const tr = document.createElement("tr");
    const diffStr = s.legDiff > 0 ? `+${s.legDiff}` : `${s.legDiff}`;
    tr.innerHTML = `
      <td><strong>${esc(s.player)}</strong></td>
      <td>${s.matchesPlayed}</td>
      <td>${s.matchesWon} / ${s.matchesDrawn || 0} / ${s.matchesLost}</td>
      <td>${s.winPct}%</td>
      <td>${s.legsWon}-${s.legsLost} <span style="color:var(--text-muted);font-size:0.8em;">(${diffStr})</span></td>
      <td><strong>${s.threeDartAvg}</strong></td>
      <td>${s.first9Avg || "-"}</td>
      <td>${s.checkoutPct}%</td>
      <td>${s.doubleHits}/${s.doubleAttempts}</td>
      <td>${s.count180}/${s.count140}/${s.count100}/${s.count60 || 0}</td>
      <td>${s.highestVisit || "-"}</td>
      <td>${s.highestCheckout || "-"}</td>
      <td>${s.bestLegDarts ? s.bestLegDarts + "d" : "-"}</td>
      <td>${s.bustCount || 0}</td>
    `;
    frag.appendChild(tr);
  });
  tbody.appendChild(frag);

  // 2. Match-by-Match view
  App.renderMatchStatsListAndDetail(App.activeTournament.getPerMatchStats(), targetMatchId);

  // Switch active tab
  const tabPlayers = document.getElementById("tab-stats-players");
  const tabMatches = document.getElementById("tab-stats-matches");
  const panelPlayers = document.getElementById("panel-stats-players");
  const panelMatches = document.getElementById("panel-stats-matches");
  if (tabPlayers) tabPlayers.style.display = "";
  if (tabMatches) tabMatches.style.display = "";
  const setTab = (mode) => {
    const isMatches = mode === "matches";
    if (tabPlayers) tabPlayers.classList.toggle("active", !isMatches);
    if (tabMatches) tabMatches.classList.toggle("active", isMatches);
    if (panelPlayers) panelPlayers.style.display = isMatches ? "none" : "block";
    if (panelMatches) panelMatches.style.display = isMatches ? "block" : "none";
  };
  if (tabPlayers) tabPlayers.onclick = () => setTab("players");
  if (tabMatches) tabMatches.onclick = () => setTab("matches");
  setTab(targetMatchId ? "matches" : "players");

  document.getElementById("modal-stats").style.display = "flex";
};

App.initModals = function() {
  const tmsBullToggle = document.getElementById("tms-bull-off-toggle");
  const tmsBullConfig = document.getElementById("tms-bull-off-config");
  if (tmsBullToggle && tmsBullConfig) {
    tmsBullToggle.addEventListener("change", (e) => {
      tmsBullConfig.style.display = e.target.checked ? "flex" : "none";
    });
  }

  document.getElementById("btn-tms-close").addEventListener("click", App.closeTournamentMatchSetup);
  document.getElementById("btn-tms-cancel").addEventListener("click", App.closeTournamentMatchSetup);

  document.getElementById("btn-tms-start").addEventListener("click", () => {
    if (!App.pendingTournamentMatch) return;
    const match = App.pendingTournamentMatch;
    const boardSel = document.getElementById("tms-board-select");
    const targetBoardId = boardSel && boardSel.value ? String(boardSel.value) : (App.findFirstFreeBoard ? App.findFirstFreeBoard() : "1");
    if (!targetBoardId || (App.boards && App.boards[targetBoardId] && App.boards[targetBoardId].match)) {
      alert("Please select a free board to start this match (or add another board).");
      return;
    }
    if (App.findBusyPlayers) {
      const busy = App.findBusyPlayers([match.player1, match.player2]);
      if (busy.length > 0) {
        const msg = busy.map(x => `${x.player} is active on Board ${x.boardId}`).join("\n");
        if (!confirm(`${msg}\n\nStart this match on Board ${targetBoardId} anyway?`)) {
          return;
        }
      }
    }

    App.pendingTournamentMatch = null;

    const startingScore = parseInt(document.getElementById("tms-game-type").value, 10) || 501;
    const legsToWin = parseInt(document.getElementById("tms-legs-to-win").value, 10) || 2;
    const doubleOut = document.getElementById("tms-out-mode").value === "double";
    const trackDoubles = document.getElementById("tms-track-doubles").checked;
    const bullOff = tmsBullToggle && tmsBullToggle.checked;
    const bullOffAfterRounds = bullOff ? (parseInt(document.getElementById("tms-bull-off-rounds").value, 10) || 15) : 0;

    document.getElementById("modal-tourney-match-setup").style.display = "none";

    App.promptMatchStarter({
      player1: match.player1,
      player2: match.player2,
      startingScore,
      legsToWin,
      doubleOut,
      trackDoubles,
      bullOffAfterRounds
    }, {
      boardId: targetBoardId,
      tournamentMatch: match,
      allowStayOnDashboard: App.boardCount > 1
    });
  });

  document.getElementById("btn-tms-save-manual").addEventListener("click", () => {
    if (!App.pendingTournamentMatch || !App.activeTournament) return;
    const match = App.pendingTournamentMatch;
    if (App.findBoardByTournamentMatch && App.findBoardByTournamentMatch(match.id)) {
      alert("This match is currently live on a board. Finish or cancel it on the board before entering a manual result.");
      return;
    }
    const downstreamBoards = App.findLiveDownstreamBoards ? App.findLiveDownstreamBoards(match) : [];
    if (downstreamBoards.length > 0) {
      alert(`Downstream knockout match is live on Board ${downstreamBoards.join(", ")}. Finish or cancel that board before editing this result.`);
      return;
    }
    const legsP1 = Math.max(0, parseInt(document.getElementById("tms-manual-legs-p1").value, 10) || 0);
    const legsP2 = Math.max(0, parseInt(document.getElementById("tms-manual-legs-p2").value, 10) || 0);
    const winnerOpt = document.getElementById("tms-manual-winner").value;
    const isGroupMatch = match.stage === "group" || !match.stage;

    let winner = null;
    if (winnerOpt === "p1") winner = match.player1;
    else if (winnerOpt === "p2") winner = match.player2;
    else if (winnerOpt === "draw") {
      if (!isGroupMatch) {
        alert("Knockout matches cannot end in a draw.");
        return;
      }
      winner = "Draw";
    } else {
      if (legsP1 > legsP2) winner = match.player1;
      else if (legsP2 > legsP1) winner = match.player2;
      else if (isGroupMatch) winner = "Draw";
      else {
        alert("Knockout matches require a winner. Please enter non-tied legs or select the winner.");
        return;
      }
    }

    const p1Stats = {
      name: match.player1, legsWon: legsP1, legsLost: legsP2, threeDartAvg: 0,
      doubleAttempts: 0, doubleHits: 0, checkoutPct: 0, highestCheckout: 0,
      count180: 0, count140: 0, count100: 0, count60: 0, totalDarts: 0, totalScore: 0
    };
    const p2Stats = {
      name: match.player2, legsWon: legsP2, legsLost: legsP1, threeDartAvg: 0,
      doubleAttempts: 0, doubleHits: 0, checkoutPct: 0, highestCheckout: 0,
      count180: 0, count140: 0, count100: 0, count60: 0, totalDarts: 0, totalScore: 0
    };

    App.activeTournament.recordMatchResult(match.id, {
      winner, legsP1, legsP2, p1Stats, p2Stats
    });

    App.saveTournamentToStorage();
    App.closeTournamentMatchSetup();
    App.renderTournamentDashboard();
    if (App.broadcastTournamentState) App.broadcastTournamentState();
  });

  document.getElementById("btn-view-mid-stats").addEventListener("click", App.openMidTournamentStats);
  document.getElementById("btn-close-stats-modal").addEventListener("click", () => document.getElementById("modal-stats").style.display = "none");
  document.getElementById("btn-modal-close-bottom").addEventListener("click", () => document.getElementById("modal-stats").style.display = "none");
};

App.openDoubleAttemptsModal = function({ player, currentScore, score, isBust, isCheckout, trackDoubles = true, defaultDartsCount, explicitDartsCount = false, onConfirm }) {
  if (App.closeDoubleAttemptsModal) App.closeDoubleAttemptsModal();
  const modal = document.getElementById("modal-double-attempts");
  if (!modal) {
    if (onConfirm) onConfirm({ doubleAttempts: isCheckout ? 1 : 0, dartsCount: defaultDartsCount, bust: Boolean(isBust) });
    return;
  }

  const contextEl = document.getElementById("modal-double-context");
  const subtitleEl = document.getElementById("modal-double-subtitle");
  const inputEl = document.getElementById("modal-double-input");
  const dartsCountSel = document.getElementById("modal-double-darts-count");
  const btnGroup = document.getElementById("modal-double-btn-group");
  const bustWrap = document.getElementById("modal-double-bust-wrap");
  const yesBtn = document.getElementById("btn-modal-double-yes");
  const bustBtn = document.getElementById("btn-modal-double-bust");
  const manualRow = document.getElementById("modal-double-manual-row");

  if (isCheckout) {
    contextEl.innerHTML = `🎯 <strong>${App.escapeHtml(player)}</strong> reached 0 from <strong>${currentScore}</strong>!`;
    subtitleEl.textContent = trackDoubles
      ? "Finished on a Double? Pick darts at double (1–3), or mark as Bust:"
      : "Did they finish on a Double?";
  } else if (isBust) {
    contextEl.innerHTML = `⚠️ <strong>${App.escapeHtml(player)}</strong> busted from <strong>${currentScore}</strong>`;
    subtitleEl.textContent = "How many darts were thrown at doubles before busting?";
  } else {
    contextEl.innerHTML = `🎯 <strong>${App.escapeHtml(player)}</strong> on <strong>${currentScore}</strong> (scored <strong>${score}</strong>)`;
    subtitleEl.textContent = "How many darts were thrown at doubles in this visit?";
  }

  const showDblPicker = !isCheckout || trackDoubles;
  if (btnGroup) btnGroup.style.display = showDblPicker ? "flex" : "none";
  if (manualRow) manualRow.style.display = showDblPicker ? "flex" : "none";
  if (bustWrap) bustWrap.style.display = isCheckout ? "block" : "none";
  if (yesBtn) yesBtn.style.display = (isCheckout && !trackDoubles) ? "block" : "none";

  let recommendedDarts = defaultDartsCount || 3;
  if (isCheckout && !explicitDartsCount) {
    const canBe1Dart = (currentScore === 50 || (currentScore <= 40 && currentScore % 2 === 0));
    const canBe2Darts = currentScore <= 110 && ![99, 102, 103, 105, 106, 108, 109].includes(currentScore);
    recommendedDarts = canBe1Dart ? 1 : (canBe2Darts ? 2 : 3);
  }
  if (dartsCountSel) dartsCountSel.value = String(recommendedDarts);

  const defaultAttempts = isCheckout ? 1 : 0;
  if (inputEl) {
    inputEl.value = defaultAttempts;
    inputEl.min = isCheckout ? "1" : "0";
    inputEl.max = "3";
  }

  const zeroBtn = btnGroup.querySelector('.modal-dbl-count-btn[data-count="0"]');
  if (zeroBtn) {
    zeroBtn.style.display = isCheckout ? "none" : "";
  }

  btnGroup.querySelectorAll(".modal-dbl-count-btn").forEach(b => {
    const count = parseInt(b.dataset.count, 10);
    if (count === defaultAttempts) {
      b.className = "btn btn-primary btn-lg modal-dbl-count-btn";
    } else {
      b.className = "btn btn-secondary btn-lg modal-dbl-count-btn";
    }
  });

  let isClosed = false;
  let keyTimer = null;

  const closeModal = () => {
    isClosed = true;
    clearTimeout(keyTimer);
    modal.style.display = "none";
    window.removeEventListener("keydown", keyHandler);
    App._pendingDoubleContext = null;
  };
  App.closeDoubleAttemptsModal = closeModal;

  const confirmAction = (doubleAttempts, asBust = false) => {
    closeModal();
    let finalDarts = asBust
      ? (explicitDartsCount ? (defaultDartsCount || 3) : 3)
      : (dartsCountSel ? parseInt(dartsCountSel.value, 10) : defaultDartsCount);
    if (isCheckout && !asBust && finalDarts < doubleAttempts) {
      finalDarts = doubleAttempts;
    }
    if (onConfirm) onConfirm({ doubleAttempts, dartsCount: finalDarts, bust: asBust });
  };

  const keyHandler = (e) => {
    if (modal.style.display !== "flex") return;
    if (e.key === "Escape") {
      closeModal();
      const numInput = document.getElementById("input-numeric-score");
      if (numInput) numInput.focus();
      return;
    }
    const inField = e.target && (e.target.tagName === "INPUT" || e.target.tagName === "SELECT");
    if (isCheckout && !inField && (e.key === "b" || e.key === "B")) {
      e.preventDefault();
      confirmAction(0, true);
      return;
    }
    if (showDblPicker && /^[0-3]$/.test(e.key) && !(e.key === "0" && isCheckout)) {
      if (inField) return;
      e.preventDefault();
      confirmAction(+e.key, false);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (!showDblPicker) {
        confirmAction(1, false);
        return;
      }
      const val = parseInt(inputEl.value, 10);
      const safeVal = isNaN(val) ? defaultAttempts : Math.min(Math.max(val, isCheckout ? 1 : 0), 3);
      confirmAction(safeVal, false);
    }
  };

  keyTimer = setTimeout(() => {
    if (!isClosed) window.addEventListener("keydown", keyHandler);
  }, 0);

  btnGroup.querySelectorAll(".modal-dbl-count-btn").forEach(b => {
    b.onclick = () => {
      const count = parseInt(b.dataset.count, 10);
      confirmAction(count, false);
    };
  });

  if (yesBtn) yesBtn.onclick = () => confirmAction(1, false);
  if (bustBtn) bustBtn.onclick = () => confirmAction(0, true);

  const submitBtn = document.getElementById("btn-modal-double-submit");
  if (submitBtn) {
    submitBtn.onclick = () => {
      const val = parseInt(inputEl.value, 10);
      const safeVal = isNaN(val) ? defaultAttempts : Math.min(Math.max(val, isCheckout ? 1 : 0), 3);
      confirmAction(safeVal, false);
    };
  }

  const closeBtn = document.getElementById("btn-close-double-modal");
  if (closeBtn) {
    closeBtn.onclick = () => {
      closeModal();
      const numInput = document.getElementById("input-numeric-score");
      if (numInput) numInput.focus();
    };
  }

  modal.style.display = "flex";
  if (inputEl && showDblPicker) {
    inputEl.focus();
    inputEl.select();
  } else {
    if (document.activeElement && typeof document.activeElement.blur === "function") {
      document.activeElement.blur();
    }
    if (yesBtn) yesBtn.focus();
  }
};
