// Tournament UI, Standings & Bracket controller
window.App = window.App || {};

App.registeredPlayers = [];

App.renderPlayerTags = function() {
  const esc = App.escapeHtml;
  const container = document.getElementById("tourney-player-tags");
  container.innerHTML = "";
  const frag = document.createDocumentFragment();
  App.registeredPlayers.forEach(p => {
    const tag = document.createElement("div");
    tag.className = "player-tag";
    tag.innerHTML = `<span>${esc(p)}</span> <span class="remove-tag">&times;</span>`;
    tag.querySelector(".remove-tag").addEventListener("click", () => {
      App.registeredPlayers = App.registeredPlayers.filter(name => name !== p);
      App.renderPlayerTags();
    });
    frag.appendChild(tag);
  });
  container.appendChild(frag);
  document.getElementById("tourney-player-count").textContent = App.registeredPlayers.length;
};

App.saveTournamentToStorage = function() {
  if (!App.activeTournament) return;
  try { localStorage.setItem("darts_tournament_data", JSON.stringify(App.activeTournament)); } catch (e) {}
};

App.loadTournamentFromStorage = function() {
  try {
    const raw = localStorage.getItem("darts_tournament_data");
    if (!raw) return;
    const data = JSON.parse(raw);
    const hydrated = Tournament.fromJSON(data);
    if (hydrated) {
      App.activeTournament = hydrated;
    } else {
      localStorage.removeItem("darts_tournament_data");
    }
  } catch (e) {
    try { localStorage.removeItem("darts_tournament_data"); } catch (_) {}
  }
};

App.getLiveFixtureMap = function() {
  const map = {};
  if (!App.getBoardIds) return map;
  App.getBoardIds().forEach(bid => {
    const b = App.boards[bid];
    if (b && b.match && b.tournamentMatchId) {
      map[b.tournamentMatchId] = {
        boardId: bid,
        state: App.getBoardStatePayload ? App.getBoardStatePayload(bid) : b.match.getStatePayload()
      };
    }
  });
  return map;
};

App.renderTournamentBoardsStrip = function() {
  const grid = document.getElementById("tourney-boards-grid");
  const removeBtn = document.getElementById("btn-remove-board");
  const addBtn = document.getElementById("btn-add-board");
  if (!grid || !App.getBoardIds) return;
  const esc = App.escapeHtml;
  const ids = App.getBoardIds();
  if (addBtn) addBtn.disabled = ids.length >= 8;
  if (removeBtn) {
    const lastBoard = App.boards[ids[ids.length - 1]];
    removeBtn.disabled = ids.length <= 1 || Boolean(lastBoard && lastBoard.match);
  }

  grid.innerHTML = "";
  const frag = document.createDocumentFragment();
  ids.forEach(bid => {
    const b = App.getBoard(bid);
    const card = document.createElement("div");
    const hasMatch = Boolean(b && b.match);
    const isFinished = Boolean(hasMatch && b.match.isFinished);
    const isBullOff = Boolean(hasMatch && !isFinished && b.match.isBullOffDue && b.match.isBullOffDue());
    card.className = "board-live-card" + (hasMatch ? " is-live" : "") + (isFinished ? " is-finished" : "");

    if (!hasMatch) {
      card.innerHTML = `
        <div class="board-card-head">
          <strong>🎯 Board ${esc(bid)}</strong>
          <span class="board-status-pill free">Free</span>
        </div>
        <div class="board-card-empty">Pick a match below to start on Board ${esc(bid)}.</div>
        <div class="board-card-actions">
          <button type="button" class="btn btn-secondary btn-sm btn-board-tv">📺 Local TV</button>
          <button type="button" class="btn btn-secondary btn-sm btn-board-qr">📱 QR</button>
        </div>
      `;
    } else {
      const st = App.getBoardStatePayload(bid);
      const players = App.getMatchPlayers(st);
      const legs = App.getMatchLegs(st);
      const stageBadge = b.stageName ? `<span class="board-stage-pill">${esc(b.stageName)}</span>` : "";
      const statusPill = isFinished
        ? `<span class="board-status-pill finished">🏆 Finished</span>`
        : (isBullOff ? `<span class="board-status-pill bulloff">🎯 Bull-off</span>` : `<span class="board-status-pill live">🟢 Live</span>`);

      const playersRows = players.map((name, idx) => {
        const isTurn = !isFinished && st.currentTurn === idx;
        return `
          <div class="board-player-row ${isTurn ? "active-turn" : ""}">
            <span class="bp-name">${isTurn ? "▸ " : ""}${esc(name)}</span>
            <span class="bp-legs">${legs[idx] ?? 0}/${st.legsToWin}</span>
            <span class="bp-score">${st.scores[idx]}</span>
          </div>
        `;
      }).join("");

      card.innerHTML = `
        <div class="board-card-head">
          <div><strong>🎯 Board ${esc(bid)}</strong> ${stageBadge}</div>
          ${statusPill}
        </div>
        <div class="board-players-list">${playersRows}</div>
        <div class="board-card-actions">
          <button type="button" class="btn btn-primary btn-sm btn-board-focus">Scorer</button>
          ${isFinished ? `<button type="button" class="btn btn-gold btn-sm btn-board-confirm">✅ Confirm</button>` : ""}
          <button type="button" class="btn btn-secondary btn-sm btn-board-tv">📺 TV</button>
          <button type="button" class="btn btn-secondary btn-sm btn-board-qr">📱 QR</button>
          <button type="button" class="btn btn-danger btn-sm btn-board-cancel" title="Cancel / Clear board">✕</button>
        </div>
      `;
      card.querySelector(".btn-board-focus").addEventListener("click", () => App.focusBoard(bid, true));
      const confirmBtn = card.querySelector(".btn-board-confirm");
      if (confirmBtn) confirmBtn.addEventListener("click", () => App.confirmFinishBoard(bid));
      card.querySelector(".btn-board-cancel").addEventListener("click", () => {
        const msg = isFinished
          ? `Discard finished match on Board ${bid} WITHOUT recording?`
          : `Cancel live match on Board ${bid}?`;
        if (confirm(msg)) App.exitBoardMatch(bid, false);
      });
    }

    card.querySelector(".btn-board-tv").addEventListener("click", () => {
      const baseUrl = window.location.href.split("?")[0].split("#")[0];
      const url = `${baseUrl}?screen=display&board=${encodeURIComponent(bid)}`;
      const win = window.open(url, `DartsScoreboard_board_${bid}`, "width=1280,height=720");
      if (win) {
        win.focus();
        setTimeout(() => App.broadcastBoardState(bid), 500);
      }
    });
    card.querySelector(".btn-board-qr").addEventListener("click", () => {
      App.openConnectPhoneModal(bid, "remote");
    });

    frag.appendChild(card);
  });
  grid.appendChild(frag);
};

App.renderGroupsInto = function(groupsContainer, tourney, opts = {}) {
  if (!groupsContainer || !tourney) return;
  const esc = App.escapeHtml;
  const readOnly = Boolean(opts.readOnly);
  const liveByFixture = opts.liveByFixture || {};
  groupsContainer.style.display = "grid";
  groupsContainer.innerHTML = "";
  const groupsFrag = document.createDocumentFragment();
  const advance = Math.max(1, tourney.advancePerGroup || 2);

  (tourney.groups || []).forEach(group => {
    const card = document.createElement("div");
    card.className = "group-card";
    const table = group.standings || [];
    const completedCount = (group.matches || []).filter(m => m.isFinished).length;
    const totalCount = (group.matches || []).length;

    const effectiveAdvance = Math.min(advance, (group.players || []).length);
    let tableHtml = `
      <div class="group-header">
        <h3 class="group-title">🎯 ${esc(group.name)}</h3>
        <span class="group-badge">${(group.players || []).length} Players • Top ${effectiveAdvance} Advance</span>
      </div>
      <div>
        <div class="section-subtitle">
          <span>Standings Table</span>
          <span style="font-size: 0.75rem; color: var(--text-muted);">Tiebreakers: Pts &gt; W &gt; Diff &gt; LF &gt; H2H &gt; Avg &gt; Dbl%</span>
        </div>
        <div class="table-wrap">
          <table class="stats-table">
            <thead>
              <tr>
                <th style="width: 42px; text-align: center;">Pos</th>
                <th>Player</th>
                <th style="width: 38px; text-align: center;">Pld</th>
                <th style="width: 38px; text-align: center;">W</th>
                <th style="width: 38px; text-align: center;">L</th>
                <th style="width: 44px; text-align: center;">+/-</th>
                <th style="width: 52px; text-align: center;" title="3-Dart Average">Avg</th>
                <th style="width: 50px; text-align: center;" title="Checkout Percentage">Dbl%</th>
                <th style="width: 44px; text-align: center; color: var(--accent-gold);">Pts</th>
              </tr>
            </thead>
            <tbody>
    `;

    table.forEach((row, idx) => {
      const isQualifying = idx < advance;
      const diffVal = row.legDiff || 0;
      const diffDisplay = diffVal > 0 ? `+${diffVal}` : `${diffVal}`;
      const renameBtn = readOnly ? "" : `<button class="btn btn-sm" style="background: none; border: none; padding: 1px 4px; cursor: pointer; color: var(--text-muted); opacity: 0.7; font-size: 0.8rem;" title="Rename ${esc(row.player)}" data-player="${esc(row.player)}" onclick="App.promptRenamePlayer(this.dataset.player)">✏️</button>`;
      tableHtml += `
        <tr class="${isQualifying ? 'qualifying-row' : ''}">
          <td style="text-align: center; font-weight: 700;">#${idx + 1}</td>
          <td>
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.5rem;">
              <strong>${esc(row.player)}</strong>
              ${renameBtn}
            </div>
          </td>
          <td style="text-align: center;">${row.played}</td>
          <td style="text-align: center;">${row.won}</td>
          <td style="text-align: center;">${row.lost}</td>
          <td style="text-align: center; color: ${diffVal > 0 ? 'var(--accent)' : (diffVal < 0 ? 'var(--accent-red)' : 'var(--text-muted)')}; font-weight: 600;">${diffDisplay}</td>
          <td style="text-align: center; font-size: 0.85rem; color: var(--text);">${row.threeDartAvg > 0 ? row.threeDartAvg : '-'}</td>
          <td style="text-align: center; font-size: 0.85rem; color: var(--text-muted);">${row.doubleAttempts > 0 ? row.checkoutPct + '%' : '-'}</td>
          <td style="text-align: center; font-weight: 700; color: var(--accent-gold); font-size: 0.95rem;">${row.points}</td>
        </tr>
      `;
    });
    tableHtml += `</tbody></table></div></div>`;

    tableHtml += `
      <div>
        <div class="section-subtitle">
          <span>Matches</span>
          <span style="font-size: 0.75rem; color: var(--text-muted);">${completedCount}/${totalCount} Completed</span>
        </div>
        <div style="display: flex; flex-direction: column; gap: 0.5rem;">
    `;

    (group.matches || []).forEach(m => {
      const isDone = m.isFinished;
      const liveInfo = liveByFixture[m.id];
      const isLive = Boolean(liveInfo && liveInfo.state && liveInfo.state.active);
      const resText = isDone ? `${m.legsP1} - ${m.legsP2}` : (isLive ? `${liveInfo.state.legsP1 || 0} - ${liveInfo.state.legsP2 || 0}` : "vs");
      const wClass1 = m.winner === m.player1 ? "winner" : "";
      const wClass2 = m.winner === m.player2 ? "winner" : "";
      const isLocked = tourney.status !== "groups";
      const livePill = isLive ? `<span class="fixture-live-pill">B${esc(liveInfo.boardId)} • ${liveInfo.state.scores[0]}-${liveInfo.state.scores[1]}</span>` : "";
      const actionBtns = readOnly
        ? livePill
        : `${livePill}
           ${isDone ? `<button class="btn btn-secondary btn-sm" title="Match Stats & Line Plot" data-match-id="${esc(m.id)}" onclick="App.openMidTournamentStats(this.dataset.matchId)">📊</button>` : ""}
           <button class="btn ${isLive ? 'btn-gold' : (isDone ? 'btn-secondary' : 'btn-primary')} btn-sm" ${isLocked ? 'disabled' : ''} data-match-id="${esc(m.id)}" onclick="App.launchTournamentFixture(this.dataset.matchId)" style="min-width: 65px;">
             ${isLive ? `Board ${esc(liveInfo.boardId)}` : (isDone ? "Edit" : "Play")}
           </button>`;
      tableHtml += `
        <div class="fixture-card ${isDone ? 'finished' : ''} ${isLive ? 'is-live' : ''}">
          <div class="fixture-matchup">
            <span class="fixture-player p1 ${wClass1}">${esc(m.player1)}</span>
            <span class="fixture-score-badge ${isDone ? 'finished' : ''}">${resText}</span>
            <span class="fixture-player p2 ${wClass2}">${esc(m.player2)}</span>
          </div>
          <div style="display:flex; gap:0.35rem; align-items:center;">
            ${actionBtns}
          </div>
        </div>
      `;
    });

    tableHtml += `</div></div>`;
    card.innerHTML = tableHtml;
    groupsFrag.appendChild(card);
  });
  groupsContainer.appendChild(groupsFrag);
};

App.renderTournamentDashboard = function() {
  const tourney = App.activeTournament;
  if (!tourney) return;
  const esc = App.escapeHtml;
  document.getElementById("tourney-dash-title").textContent = tourney.name;
  let championBadge = "";
  if (tourney.status === "finished" && Array.isArray(tourney.knockoutRounds) && tourney.knockoutRounds.length > 0) {
    const finalRound = tourney.knockoutRounds[tourney.knockoutRounds.length - 1];
    const finalWinner = finalRound && finalRound[0] && finalRound[0].winner;
    if (finalWinner) {
      championBadge = `<span class="group-badge" style="color: #0d1117; background: var(--accent-gold); margin-left: 0.5rem; font-weight: 700;">🏆 Champion: ${esc(finalWinner)}</span>`;
    }
  }
  document.getElementById("tourney-dash-meta").innerHTML = `
    <span class="group-badge" style="color: var(--accent); background: rgba(35, 134, 54, 0.15);">
      ${tourney.format === "groups" ? "Groups + Knockout Tree" : "Direct Knockout Tree"}
    </span>
    <span class="group-badge" style="color: var(--accent-gold); background: rgba(227, 179, 65, 0.15); margin-left: 0.5rem;">
      STATUS: ${esc(tourney.status.toUpperCase())}
    </span>
    ${championBadge}
  `;

  App.renderTournamentBoardsStrip();

  const liveByFixture = App.getLiveFixtureMap();
  const groupsContainer = document.getElementById("tourney-groups-container");
  const advanceBox = document.getElementById("tourney-advance-box");
  const bracketContainer = document.getElementById("tourney-bracket-container");

  if (tourney.format === "groups") {
    App.renderGroupsInto(groupsContainer, tourney, { readOnly: false, liveByFixture });

    if (tourney.status === "groups") {
      advanceBox.style.display = "block";
      const allDone = tourney.groups.every(g => g.matches.every(m => m.isFinished));
      const advanceBtn = document.getElementById("btn-advance-to-knockout");
      const advStrategySelect = document.getElementById("tourney-advance-strategy");
      if (advStrategySelect) {
        if (tourney.knockoutStrategy) advStrategySelect.value = tourney.knockoutStrategy;
        advStrategySelect.onchange = () => {
          tourney.knockoutStrategy = advStrategySelect.value;
          App.saveTournamentToStorage();
        };
      }
      if (allDone) {
        advanceBtn.className = "btn btn-primary btn-lg";
        advanceBtn.innerHTML = "🏆 All Group Matches Completed! Advance to Knockout Bracket →";
      } else {
        advanceBtn.className = "btn btn-gold btn-lg";
        advanceBtn.innerHTML = "🚀 Advance Qualifiers to Knockout Bracket";
      }
      advanceBtn.onclick = () => {
        if (App.hasActiveGroupMatches && App.hasActiveGroupMatches()) {
          alert("One or more group matches are still live on a board. Finish or cancel those matches before advancing to Knockout.");
          return;
        }
        if (!allDone && !confirm("Some group matches are still unplayed. Advance top players to knockout anyway?")) {
          return;
        }
        const strategy = advStrategySelect ? advStrategySelect.value : (tourney.knockoutStrategy || "crossover");
        tourney.generateKnockoutFromGroups(strategy);
        App.saveTournamentToStorage();
        App.renderTournamentDashboard();
        if (App.broadcastTournamentState) App.broadcastTournamentState();
      };
    } else {
      advanceBox.style.display = "none";
    }
  } else {
    groupsContainer.style.display = "none";
    advanceBox.style.display = "none";
  }

  if (tourney.status === "knockout" || tourney.status === "finished" || tourney.format === "direct_knockout" || tourney.format === "knockout") {
    bracketContainer.style.display = "block";
    App.renderBracketInto(document.getElementById("bracket-tree-view"), tourney, { readOnly: false, liveByFixture });
  } else {
    bracketContainer.style.display = "none";
  }

  const repContainer = document.getElementById("tourney-repechage-container");
  if (repContainer) {
    if (tourney.repechageConfig && tourney.repechageConfig.enabled && tourney.repechageRounds && tourney.repechageRounds.length > 0) {
      repContainer.style.display = "block";
      App.renderRepechageInto(document.getElementById("repechage-tree-view"), tourney, { readOnly: false, liveByFixture });
    } else {
      repContainer.style.display = "none";
    }
  }
};

App.createMatchCardElement = function(m, opts = {}) {
  const esc = App.escapeHtml;
  const readOnly = Boolean(opts.readOnly);
  const liveByFixture = opts.liveByFixture || {};
  const liveInfo = liveByFixture[m.id];
  const isLive = Boolean(liveInfo && liveInfo.state && liveInfo.state.active);
  const card = document.createElement("div");
  card.className = "bracket-match" + (isLive ? " is-live" : "");
  const p1 = m.player1 || "TBD";
  const p2 = m.player2 || "TBD";
  const isBye = p1 === "BYE" || p2 === "BYE";
  const canPlay = m.player1 && m.player2 && !isBye;
  const isDone = m.isFinished;

  const p1Right = isDone ? m.legsP1 : (isLive ? `${liveInfo.state.scores[0]} (${liveInfo.state.legsP1 || 0})` : "-");
  const p2Right = isDone ? m.legsP2 : (isLive ? `${liveInfo.state.scores[1]} (${liveInfo.state.legsP2 || 0})` : "-");
  const liveTag = isLive ? `<span class="fixture-live-pill">Board ${esc(liveInfo.boardId)}</span>` : "";

  card.innerHTML = `
    <div class="bracket-match-p ${m.winner && m.winner === m.player1 ? 'winner' : ''}">
      <span>${esc(p1)}</span>
      <strong>${p1Right}</strong>
    </div>
    <div class="bracket-match-p ${m.winner && m.winner === m.player2 ? 'winner' : ''}">
      <span>${esc(p2)}</span>
      <strong>${p2Right}</strong>
    </div>
    <div style="display:flex; justify-content:flex-end; gap:0.35rem; margin-top:0.4rem; align-items:center;">
      ${isBye && isDone ? '<span style="font-size: 0.75rem; color: var(--accent); padding: 0.2rem 0.5rem; font-weight: 600;">BYE ADVANCE</span>' :
        (readOnly ? liveTag :
          `${liveTag}${isDone && !isBye ? `<button class="btn btn-secondary btn-sm" title="Match Stats & Line Plot" data-match-id="${esc(m.id)}" onclick="App.openMidTournamentStats(this.dataset.matchId)">📊</button>` : ""}<button class="btn ${isLive ? 'btn-gold' : 'btn-secondary'} btn-sm" ${!canPlay ? 'disabled' : ''} data-match-id="${esc(m.id)}" onclick="App.launchTournamentFixture(this.dataset.matchId)">${isLive ? `Board ${esc(liveInfo.boardId)}` : (isDone ? 'Modify / Replay' : 'Play')}</button>`
        )
      }
    </div>
  `;
  return card;
};

App.renderBracketInto = function(container, tourney, opts = {}) {
  if (!container) return;
  container.innerHTML = "";
  if (!tourney || !tourney.knockoutRounds) return;

  const totalRounds = tourney.knockoutRounds.length;
  const repEnabled = Boolean(tourney.repechageConfig && tourney.repechageConfig.enabled && tourney.repechageRounds && tourney.repechageRounds.length > 0);
  const frag = document.createDocumentFragment();

  tourney.knockoutRounds.forEach((round, rIdx) => {
    const col = document.createElement("div");
    col.className = "bracket-column";
    let roundTitle = `Round ${rIdx + 1}`;
    if (rIdx === totalRounds - 1) {
      roundTitle = "🏆 Grand Final";
    } else if (rIdx === totalRounds - 2) {
      roundTitle = repEnabled ? "Semi-Finals (Cross-Over)" : "Semi-Finals";
    } else if (rIdx === totalRounds - 3) {
      roundTitle = repEnabled ? "Main Half-Finals" : "Quarter-Finals";
    } else if (repEnabled && rIdx === 0 && totalRounds === 3) {
      roundTitle = "Round 1 (Half-Finals)";
    } else if (repEnabled && rIdx === 0 && totalRounds === 4) {
      roundTitle = "Quarter-Finals";
    } else if (!repEnabled && rIdx === totalRounds - 4) {
      roundTitle = "Round of 16";
    }

    col.innerHTML = `<h4>${roundTitle}</h4>`;
    round.forEach(m => {
      col.appendChild(App.createMatchCardElement(m, opts));
    });
    frag.appendChild(col);
  });

  if (tourney.enableBronzeMatch && tourney.bronzeMatch) {
    const col = document.createElement("div");
    col.className = "bracket-column";
    col.innerHTML = `<h4>🥉 3rd Place Playoff</h4>`;
    col.appendChild(App.createMatchCardElement(tourney.bronzeMatch, opts));
    frag.appendChild(col);
  }
  container.appendChild(frag);
};

App.renderBracketTree = function() {
  App.renderBracketInto(document.getElementById("bracket-tree-view"), App.activeTournament, {
    readOnly: false,
    liveByFixture: App.getLiveFixtureMap()
  });
};

App.renderRepechageInto = function(container, tourney, opts = {}) {
  if (!container) return;
  container.innerHTML = "";
  if (!tourney || !tourney.repechageRounds) return;

  const totalRepRounds = tourney.repechageRounds.length;
  const frag = document.createDocumentFragment();
  tourney.repechageRounds.forEach((round, rIdx) => {
    const col = document.createElement("div");
    col.className = "bracket-column";
    let roundTitle = `Repechage Round ${rIdx + 1}`;
    if (rIdx === totalRepRounds - 1) roundTitle = "🎯 Repechage Finals (Top & Bottom)";
    else if (rIdx === 0) roundTitle = "Repechage R1 (Losers)";
    col.innerHTML = `<h4>${roundTitle}</h4>`;
    round.forEach(m => {
      col.appendChild(App.createMatchCardElement(m, opts));
    });
    frag.appendChild(col);
  });
  container.appendChild(frag);
};

App.renderRepechageTree = function() {
  App.renderRepechageInto(document.getElementById("repechage-tree-view"), App.activeTournament, {
    readOnly: false,
    liveByFixture: App.getLiveFixtureMap()
  });
};

App.downloadCSV = function() {
  if (!App.activeTournament) return;
  const stem = App.activeTournament.name.replace(/\s+/g, "_");
  App.downloadFile(`${stem}_stats.csv`, App.activeTournament.exportCSV(), "text/csv;charset=utf-8;");
};

App.downloadWorkbookXLS = function() {
  if (!App.activeTournament) return;
  const stem = App.activeTournament.name.replace(/\s+/g, "_");
  App.downloadFile(`${stem}_stats.xls`, App.activeTournament.exportWorkbookXLS(), "application/vnd.ms-excel;charset=utf-8;");
};

App.downloadTournamentJSON = function() {
  if (!App.activeTournament) return;
  const stem = App.activeTournament.name.replace(/\s+/g, "_");
  App.downloadFile(`${stem}_backup.json`, JSON.stringify(App.activeTournament, null, 2), "application/json;charset=utf-8;");
};

App.initTournamentUI = function() {
  const playerInput = document.getElementById("tourney-player-input");
  const addPlayerBtn = document.getElementById("btn-tourney-add-player");
  const shuffleBtn = document.getElementById("btn-tourney-shuffle");

  function addPlayersFromInput() {
    if (!playerInput) return;
    const raw = playerInput.value;
    if (!raw || !raw.trim()) return;
    const parts = raw.split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
    let added = false;
    parts.forEach(name => {
      if (["bye", "draw", "tbd"].includes(name.toLowerCase())) return;
      if (!App.registeredPlayers.includes(name)) {
        App.registeredPlayers.push(name);
        added = true;
      }
    });
    if (added) {
      playerInput.value = "";
      App.renderPlayerTags();
    }
  }

  if (addPlayerBtn) addPlayerBtn.addEventListener("click", addPlayersFromInput);
  if (playerInput) {
    playerInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addPlayersFromInput();
      }
    });
  }

  if (shuffleBtn) {
    shuffleBtn.addEventListener("click", () => {
      for (let i = App.registeredPlayers.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [App.registeredPlayers[i], App.registeredPlayers[j]] = [App.registeredPlayers[j], App.registeredPlayers[i]];
      }
      App.renderPlayerTags();
    });
  }

  document.querySelectorAll("input[name='tourney-format']").forEach(radio => {
    radio.addEventListener("change", (e) => {
      const isGroups = e.target.value === "groups";
      const groupsCfg = document.getElementById("tourney-groups-config");
      if (groupsCfg) groupsCfg.style.display = isGroups ? "grid" : "none";
      const koConfig = document.getElementById("tourney-knockout-config");
      if (koConfig) koConfig.style.display = isGroups ? "none" : "block";
    });
  });

  const repToggle = document.getElementById("tourney-repechage-toggle");
  const tourneyBullToggle = document.getElementById("tourney-bull-off-toggle");
  const startTourneyBtn = document.getElementById("btn-create-tourney-start");
  if (startTourneyBtn) {
    startTourneyBtn.addEventListener("click", () => {
      addPlayersFromInput();
      if (App.registeredPlayers.length < 2) { alert("Please register at least 2 players"); return; }
      const formatEl = document.querySelector("input[name='tourney-format']:checked");
      const format = formatEl ? formatEl.value : "groups";
      const groupCount = parseInt(document.getElementById("tourney-group-count")?.value, 10) || 2;
      const advancePerGroup = parseInt(document.getElementById("tourney-advance-count")?.value, 10) || 2;
      const knockoutStrategy = document.getElementById("tourney-knockout-strategy")?.value || "crossover";
      const gameScore = parseInt(document.getElementById("tourney-game-type")?.value, 10) || 501;
      const legsToWin = parseInt(document.getElementById("tourney-legs-to-win")?.value, 10) || 2;
      const doubleOut = (document.getElementById("tourney-out-mode")?.value || "double") === "double";
      const tBullOff = Boolean(tourneyBullToggle && tourneyBullToggle.checked);
      const tBullRounds = tBullOff ? (parseInt(document.getElementById("tourney-bull-off-rounds")?.value, 10) || 15) : 0;

      const isDirectKnockout = format === "direct_knockout";
      const repActive = Boolean(isDirectKnockout && repToggle && repToggle.checked);
      const bronzeToggle = document.getElementById("tourney-bronze-toggle");

      const repechageConfig = {
        enabled: repActive
      };

      const enableBronzeMatch = bronzeToggle ? bronzeToggle.checked : true;
      const boardCount = Math.max(1, Math.min(8, parseInt(document.getElementById("tourney-board-count")?.value, 10) || 1));

      App.activeTournament = new Tournament({
        name: "Darts Championship",
        format,
        players: [...App.registeredPlayers],
        groupCount,
        advancePerGroup,
        knockoutStrategy,
        startingScore: gameScore,
        legsToWin,
        doubleOut,
        trackDoubles: true,
        bullOffAfterRounds: tBullRounds,
        repechageConfig,
        enableBronzeMatch,
        seedBracket: true,
        boardCount
      });

      App.activeTournament.start();
      App.ensureBoards(boardCount);
      App.saveTournamentToStorage();
      App.broadcastTournamentState();
      App.showView("tourneyDash");
    });
  }

  document.getElementById("btn-add-board")?.addEventListener("click", () => {
    if (App.boardCount >= 8) return;
    App.ensureBoards(App.boardCount + 1);
    App.saveTournamentToStorage();
    App.renderTournamentBoardsStrip();
  });

  document.getElementById("btn-remove-board")?.addEventListener("click", () => {
    if (App.boardCount <= 1) return;
    const lastId = String(App.boardCount);
    if (App.boards[lastId] && App.boards[lastId].match) {
      alert(`Board ${lastId} currently has a live match. Finish or cancel it before removing Board ${lastId}.`);
      return;
    }
    App.ensureBoards(App.boardCount - 1);
    App.saveTournamentToStorage();
    App.renderTournamentBoardsStrip();
  });

  document.getElementById("btn-open-overview-tv")?.addEventListener("click", () => {
    const baseUrl = window.location.href.split("?")[0].split("#")[0];
    const win = window.open(`${baseUrl}?screen=overview`, "DartsTournamentOverview", "width=1366,height=768");
    if (win) {
      win.focus();
      setTimeout(() => {
        App.broadcastBoardConfig();
        App.broadcastAllBoards();
        App.broadcastTournamentState();
      }, 500);
    }
  });

  document.getElementById("btn-boards-connect-qr")?.addEventListener("click", () => {
    App.openConnectPhoneModal(App.focusedBoardId || "1", "remote");
  });

  document.getElementById("btn-export-csv")?.addEventListener("click", App.downloadCSV);
  document.getElementById("btn-modal-export-csv")?.addEventListener("click", App.downloadCSV);
  document.getElementById("btn-export-xlsx")?.addEventListener("click", App.downloadWorkbookXLS);
  document.getElementById("btn-modal-export-xlsx")?.addEventListener("click", App.downloadWorkbookXLS);
  document.getElementById("btn-export-tourney-json")?.addEventListener("click", App.downloadTournamentJSON);
  document.getElementById("btn-modal-export-json")?.addEventListener("click", App.downloadTournamentJSON);

  const editPlayersBtn = document.getElementById("btn-edit-tourney-players");
  if (editPlayersBtn) {
    editPlayersBtn.addEventListener("click", () => App.openEditPlayersModal());
  }

  const closeEditBtn = document.getElementById("btn-close-edit-players");
  const cancelEditBtn = document.getElementById("btn-cancel-edit-players");
  if (closeEditBtn) closeEditBtn.addEventListener("click", () => App.closeEditPlayersModal());
  if (cancelEditBtn) cancelEditBtn.addEventListener("click", () => App.closeEditPlayersModal());

  const saveAllBtn = document.getElementById("btn-save-all-players");
  if (saveAllBtn) {
    saveAllBtn.addEventListener("click", () => App.saveAllPlayerRenames());
  }

  document.getElementById("btn-new-tournament")?.addEventListener("click", () => {
    if (confirm("Reset current tournament and create a new one?")) {
      if (App.getBoardIds) {
        App.getBoardIds().forEach(bid => {
          const b = App.boards[bid];
          if (b && b.match && b.isTournamentMatch) {
            b.match = null;
            b.tournamentMatch = null;
            b.tournamentMatchId = null;
            b.stageName = null;
            b.isTournamentMatch = false;
            b.bullOffThrows = [];
            b.camera = { capturedDarts: 0, thumbs: [null, null, null], visitKey: "" };
            App.broadcastBoardState(bid);
          }
        });
      }
      App.activeTournament = null;
      localStorage.removeItem("darts_tournament_data");
      const anyActive = App.getBoardIds && App.getBoardIds().some(bid => App.boards[bid] && App.boards[bid].match);
      if (!anyActive) App.ensureBoards(1);
      else App.saveActiveBoardsToStorage();
      App.broadcastTournamentState();
      App.showView("tourneySetup");
    }
  });
};

App.promptRenamePlayer = function(oldName) {
  const newName = prompt(`Rename player "${oldName}" to:`, oldName);
  if (!newName || newName.trim() === "" || newName.trim() === oldName) return;
  const success = App.renameTournamentPlayer(oldName, newName.trim());
  if (success) {
    App.saveTournamentToStorage();
    App.renderTournamentDashboard();
  }
};

App.renameTournamentPlayer = function(oldName, newName) {
  if (!App.activeTournament) return false;
  const res = App.activeTournament.renamePlayer(oldName, newName);
  if (!res.success) {
    alert(res.error || "Failed to rename player");
    return false;
  }
  const regIdx = App.registeredPlayers.indexOf(oldName);
  if (regIdx !== -1) App.registeredPlayers[regIdx] = newName;
  App.renderPlayerTags();

  const updatedBoardIds = [];
  if (App.getBoardIds) {
    App.getBoardIds().forEach(bid => {
      const b = App.boards[bid];
      if (!b || !b.isTournamentMatch) return;
      let changed = false;
      if (b.tournamentMatch) {
        if (b.tournamentMatch.player1 === oldName) { b.tournamentMatch.player1 = newName; changed = true; }
        if (b.tournamentMatch.player2 === oldName) { b.tournamentMatch.player2 = newName; changed = true; }
        if (b.tournamentMatch.winner === oldName) { b.tournamentMatch.winner = newName; changed = true; }
      }
      if (b.match) {
        if (Array.isArray(b.match.players)) {
          b.match.players.forEach((p, idx) => {
            if (p === oldName) { b.match.players[idx] = newName; changed = true; }
          });
        }
        if (b.match.winner === oldName) { b.match.winner = newName; changed = true; }
      }
      if (changed) updatedBoardIds.push(bid);
    });
  }
  if (updatedBoardIds.length > 0) {
    App.saveActiveBoardsToStorage();
    updatedBoardIds.forEach(bid => App.broadcastBoardState(bid));
  }
  App.broadcastTournamentState();
  return true;
};

App.openEditPlayersModal = function() {
  if (!App.activeTournament || !App.activeTournament.players) return;
  const container = document.getElementById("edit-players-list");
  if (!container) return;
  const esc = App.escapeHtml;
  container.innerHTML = "";

  App.activeTournament.players.forEach((p, idx) => {
    const row = document.createElement("div");
    row.style.cssText = "display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.75rem;";
    row.innerHTML = `
      <span style="min-width: 65px; font-weight: 600; font-size: 0.85rem; color: var(--text-muted);">#${idx + 1}:</span>
      <input type="text" class="form-control edit-player-input" data-original-name="${esc(p)}" value="${esc(p)}" style="flex: 1;">
      <button class="btn btn-secondary btn-sm btn-rename-single" style="white-space: nowrap; min-width: 60px;">Save</button>
    `;
    const input = row.querySelector(".edit-player-input");
    const saveBtn = row.querySelector(".btn-rename-single");

    const doSave = () => {
      const orig = input.dataset.originalName;
      const val = input.value.trim();
      if (!val || val === orig) return;
      if (App.renameTournamentPlayer(orig, val)) {
        input.dataset.originalName = val;
        App.saveTournamentToStorage();
        App.renderTournamentDashboard();
        saveBtn.className = "btn btn-gold btn-sm btn-rename-single";
        saveBtn.textContent = "Saved ✓";
        setTimeout(() => {
          saveBtn.className = "btn btn-secondary btn-sm btn-rename-single";
          saveBtn.textContent = "Save";
        }, 1500);
      }
    };

    saveBtn.addEventListener("click", doSave);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        doSave();
      }
    });

    container.appendChild(row);
  });

  const modal = document.getElementById("modal-edit-players");
  if (modal) modal.style.display = "flex";
};

App.closeEditPlayersModal = function() {
  const modal = document.getElementById("modal-edit-players");
  if (modal) modal.style.display = "none";
};

App.saveAllPlayerRenames = function() {
  const inputs = document.querySelectorAll(".edit-player-input");
  let anyChanged = false;
  inputs.forEach(input => {
    const orig = input.dataset.originalName;
    const val = input.value.trim();
    if (val && val !== orig) {
      if (App.renameTournamentPlayer(orig, val)) {
        input.dataset.originalName = val;
        anyChanged = true;
      }
    }
  });
  if (anyChanged) {
    App.saveTournamentToStorage();
    App.renderTournamentDashboard();
  }
  App.closeEditPlayersModal();
};
