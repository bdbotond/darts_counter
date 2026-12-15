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

  const groupsContainer = document.getElementById("tourney-groups-container");
  const advanceBox = document.getElementById("tourney-advance-box");
  const bracketContainer = document.getElementById("tourney-bracket-container");

  if (tourney.format === "groups") {
    groupsContainer.style.display = "grid";
    groupsContainer.innerHTML = "";
    const groupsFrag = document.createDocumentFragment();
    const advance = Math.max(1, tourney.advancePerGroup || 2);

    tourney.groups.forEach(group => {
      const card = document.createElement("div");
      card.className = "group-card";
      const table = group.standings || [];
      const completedCount = group.matches.filter(m => m.isFinished).length;
      const totalCount = group.matches.length;

      let tableHtml = `
        <div class="group-header">
          <h3 class="group-title">🎯 ${esc(group.name)}</h3>
          <span class="group-badge">${group.players.length} Players • Top ${advance} Advance</span>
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
        tableHtml += `
          <tr class="${isQualifying ? 'qualifying-row' : ''}">
            <td style="text-align: center; font-weight: 700;">#${idx + 1}</td>
            <td>
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.5rem;">
                <strong>${esc(row.player)}</strong>
                <button class="btn btn-sm" style="background: none; border: none; padding: 1px 4px; cursor: pointer; color: var(--text-muted); opacity: 0.7; font-size: 0.8rem;" title="Rename ${esc(row.player)}" data-player="${esc(row.player)}" onclick="App.promptRenamePlayer(this.dataset.player)">✏️</button>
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

      group.matches.forEach(m => {
        const isDone = m.isFinished;
        const resText = isDone ? `${m.legsP1} - ${m.legsP2}` : "vs";
        const wClass1 = m.winner === m.player1 ? "winner" : "";
        const wClass2 = m.winner === m.player2 ? "winner" : "";
        const isLocked = tourney.status !== "groups";
        tableHtml += `
          <div class="fixture-card ${isDone ? 'finished' : ''}">
            <div class="fixture-matchup">
              <span class="fixture-player p1 ${wClass1}">${esc(m.player1)}</span>
              <span class="fixture-score-badge ${isDone ? 'finished' : ''}">${resText}</span>
              <span class="fixture-player p2 ${wClass2}">${esc(m.player2)}</span>
            </div>
            <div style="display:flex; gap:0.35rem; align-items:center;">
              ${isDone ? `<button class="btn btn-secondary btn-sm" title="Match Stats & Line Plot" data-match-id="${esc(m.id)}" onclick="App.openMidTournamentStats(this.dataset.matchId)">📊</button>` : ""}
              <button class="btn ${isDone ? 'btn-secondary' : 'btn-primary'} btn-sm" ${isLocked ? 'disabled' : ''} data-match-id="${esc(m.id)}" onclick="App.launchTournamentFixture(this.dataset.matchId)" style="min-width: 65px;">
                ${isDone ? "Edit" : "Play"}
              </button>
            </div>
          </div>
        `;
      });

      tableHtml += `</div></div>`;
      card.innerHTML = tableHtml;
      groupsFrag.appendChild(card);
    });
    groupsContainer.appendChild(groupsFrag);

    if (tourney.status === "groups") {
      advanceBox.style.display = "block";
      const allDone = tourney.groups.every(g => g.matches.every(m => m.isFinished));
      const advanceBtn = document.getElementById("btn-advance-to-knockout");
      const advStrategySelect = document.getElementById("tourney-advance-strategy");
      if (advStrategySelect && tourney.knockoutStrategy) {
        advStrategySelect.value = tourney.knockoutStrategy;
      }
      if (allDone) {
        advanceBtn.className = "btn btn-primary btn-lg";
        advanceBtn.innerHTML = "🏆 All Group Matches Completed! Advance to Knockout Bracket →";
      } else {
        advanceBtn.className = "btn btn-gold btn-lg";
        advanceBtn.innerHTML = "🚀 Advance Qualifiers to Knockout Bracket";
      }
      advanceBtn.onclick = () => {
        if (!allDone && !confirm("Some group matches are still unplayed. Advance top players to knockout anyway?")) {
          return;
        }
        const strategy = advStrategySelect ? advStrategySelect.value : (tourney.knockoutStrategy || "crossover");
        tourney.generateKnockoutFromGroups(strategy);
        App.saveTournamentToStorage();
        App.renderTournamentDashboard();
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
    App.renderBracketTree();
  } else {
    bracketContainer.style.display = "none";
  }

  const repContainer = document.getElementById("tourney-repechage-container");
  if (repContainer) {
    if (tourney.repechageConfig && tourney.repechageConfig.enabled && tourney.repechageRounds && tourney.repechageRounds.length > 0) {
      repContainer.style.display = "block";
      App.renderRepechageTree();
    } else {
      repContainer.style.display = "none";
    }
  }
};

App.createMatchCardElement = function(m) {
  const esc = App.escapeHtml;
  const card = document.createElement("div");
  card.className = "bracket-match";
  const p1 = m.player1 || "TBD";
  const p2 = m.player2 || "TBD";
  const isBye = p1 === "BYE" || p2 === "BYE";
  const canPlay = m.player1 && m.player2 && !isBye;
  const isDone = m.isFinished;

  card.innerHTML = `
    <div class="bracket-match-p ${m.winner && m.winner === m.player1 ? 'winner' : ''}">
      <span>${esc(p1)}</span>
      <strong>${isDone ? m.legsP1 : '-'}</strong>
    </div>
    <div class="bracket-match-p ${m.winner && m.winner === m.player2 ? 'winner' : ''}">
      <span>${esc(p2)}</span>
      <strong>${isDone ? m.legsP2 : '-'}</strong>
    </div>
    <div style="display:flex; justify-content:flex-end; gap:0.35rem; margin-top:0.4rem;">
      ${isBye && isDone ? '<span style="font-size: 0.75rem; color: var(--accent); padding: 0.2rem 0.5rem; font-weight: 600;">BYE ADVANCE</span>' :
        `${isDone && !isBye ? `<button class="btn btn-secondary btn-sm" title="Match Stats & Line Plot" data-match-id="${esc(m.id)}" onclick="App.openMidTournamentStats(this.dataset.matchId)">📊</button>` : ""}<button class="btn btn-secondary btn-sm" ${!canPlay ? 'disabled' : ''} data-match-id="${esc(m.id)}" onclick="App.launchTournamentFixture(this.dataset.matchId)">${isDone ? 'Modify / Replay' : 'Play'}</button>`
      }
    </div>
  `;
  return card;
};

App.renderBracketTree = function() {
  const container = document.getElementById("bracket-tree-view");
  container.innerHTML = "";
  if (!App.activeTournament || !App.activeTournament.knockoutRounds) return;

  const tourney = App.activeTournament;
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
      col.appendChild(App.createMatchCardElement(m));
    });
    frag.appendChild(col);
  });

  if (tourney.enableBronzeMatch && tourney.bronzeMatch) {
    const col = document.createElement("div");
    col.className = "bracket-column";
    col.innerHTML = `<h4>🥉 3rd Place Playoff</h4>`;
    col.appendChild(App.createMatchCardElement(tourney.bronzeMatch));
    frag.appendChild(col);
  }
  container.appendChild(frag);
};

App.renderRepechageTree = function() {
  const container = document.getElementById("repechage-tree-view");
  if (!container) return;
  container.innerHTML = "";
  const tourney = App.activeTournament;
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
      col.appendChild(App.createMatchCardElement(m));
    });
    frag.appendChild(col);
  });
  container.appendChild(frag);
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
        seedBracket: true
      });

      App.activeTournament.start();
      App.saveTournamentToStorage();
      App.showView("tourneyDash");
    });
  }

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
      App.activeTournament = null;
      localStorage.removeItem("darts_tournament_data");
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

  if (App.currentTournamentMatch) {
    if (App.currentTournamentMatch.player1 === oldName) App.currentTournamentMatch.player1 = newName;
    if (App.currentTournamentMatch.player2 === oldName) App.currentTournamentMatch.player2 = newName;
    if (App.currentTournamentMatch.winner === oldName) App.currentTournamentMatch.winner = newName;
  }
  if (App.activeMatch) {
    if (App.activeMatch.player1 === oldName) App.activeMatch.player1 = newName;
    if (App.activeMatch.player2 === oldName) App.activeMatch.player2 = newName;
    if (App.activeMatch.winner === oldName) App.activeMatch.winner = newName;
  }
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
