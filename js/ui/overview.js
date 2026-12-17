// Tournament Overview TV Screen controller (?screen=overview)
window.App = window.App || {};

App.initOverview = function() {
  const hideIds = ["main-app-container", "spectator-screen", "remote-screen", "camera-screen"];
  hideIds.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = "none";
  });
  const ovScreen = document.getElementById("overview-screen");
  if (ovScreen) ovScreen.style.display = "flex";

  const sync = new SyncHub(false, { mode: "overview" });
  App.sync = sync;

  let boardConfig = { boardCount: 1, boards: [{ id: "1", label: "Board 1" }] };
  const boardStates = {};
  let tournamentState = null;

  const elTitle = document.getElementById("ov-title");
  const elMeta = document.getElementById("ov-meta");
  const elBoardsGrid = document.getElementById("ov-boards-grid");
  const elGroups = document.getElementById("ov-groups-container");
  const elBracketWrap = document.getElementById("ov-bracket-container");
  const elBracketView = document.getElementById("ov-bracket-tree-view");
  const elRepWrap = document.getElementById("ov-repechage-container");
  const elRepView = document.getElementById("ov-repechage-tree-view");
  const elEmptyTourney = document.getElementById("ov-no-tournament");

  function renderBoards() {
    if (!elBoardsGrid) return;
    const esc = App.escapeHtml;
    const boards = Array.isArray(boardConfig.boards) && boardConfig.boards.length
      ? boardConfig.boards
      : [{ id: "1", label: "Board 1" }];
    elBoardsGrid.innerHTML = "";
    const frag = document.createDocumentFragment();
    boards.forEach(b => {
      const st = boardStates[b.id];
      const card = document.createElement("div");
      const isLive = Boolean(st && st.active && st.id);
      const isFin = Boolean(isLive && st.isFinished);
      card.className = "ov-board-card" + (isLive ? " is-live" : "") + (isFin ? " is-finished" : "");
      card.title = `Open Board ${b.id} Second Screen`;

      if (!isLive) {
        card.innerHTML = `
          <div class="ov-board-head">
            <strong>🎯 ${esc(b.label || `Board ${b.id}`)}</strong>
            <span class="board-status-pill free">Waiting</span>
          </div>
          <div class="ov-board-idle">Ready for next match</div>
        `;
      } else {
        const players = App.getMatchPlayers(st);
        const legs = App.getMatchLegs(st);
        const statsList = App.getMatchPlayerStats(st);
        const checkouts = Array.isArray(st.checkouts) ? st.checkouts : [st.p1Checkout, st.p2Checkout];
        const statusPill = isFin
          ? `<span class="board-status-pill finished">🏆 ${esc(st.winner)}</span>`
          : (st.isBullOffDue
            ? `<span class="board-status-pill bulloff">🎯 Bull-off</span>`
            : `<span class="board-status-pill live">🟢 Live • L${st.currentLegIndex || 1}</span>`);

        const rows = players.map((name, idx) => {
          const isTurn = !isFin && st.currentTurn === idx;
          const co = checkouts[idx] ? `<span class="ov-co">🎯 ${esc(checkouts[idx])}</span>` : "";
          const avg = statsList[idx] ? statsList[idx].threeDartAvg : "0.00";
          return `
            <div class="ov-player-row ${isTurn ? "active-turn" : ""}">
              <div class="ov-p-left">
                <span class="ov-p-name">${isTurn ? "▸ " : ""}${esc(name)}</span>
                <span class="ov-p-meta">3DA ${avg} ${co}</span>
              </div>
              <div class="ov-p-right">
                <span class="ov-p-legs">${legs[idx] ?? 0}/${st.legsToWin}</span>
                <span class="ov-p-score">${st.scores[idx]}</span>
              </div>
            </div>
          `;
        }).join("");

        card.innerHTML = `
          <div class="ov-board-head">
            <div><strong>🎯 ${esc(b.label || `Board ${b.id}`)}</strong> ${st.stageName ? `<span class="board-stage-pill">${esc(st.stageName)}</span>` : ""}</div>
            ${statusPill}
          </div>
          <div class="ov-players-list">${rows}</div>
        `;
      }
      card.addEventListener("click", () => {
        window.open(App.buildDeviceUrl(window.location.href, "display", b.id), "_blank");
      });
      frag.appendChild(card);
    });
    elBoardsGrid.appendChild(frag);
  }

  function renderTournament() {
    const esc = App.escapeHtml;
    if (!tournamentState) {
      if (elTitle) elTitle.textContent = "🏆 Live Boards Overview";
      if (elMeta) elMeta.innerHTML = `<span class="group-badge">No active tournament</span>`;
      if (elEmptyTourney) elEmptyTourney.style.display = "block";
      if (elGroups) elGroups.style.display = "none";
      if (elBracketWrap) elBracketWrap.style.display = "none";
      if (elRepWrap) elRepWrap.style.display = "none";
      return;
    }
    if (elEmptyTourney) elEmptyTourney.style.display = "none";
    if (elTitle) elTitle.textContent = `🏆 ${tournamentState.name || "Darts Tournament"}`;

    let champBadge = "";
    if (tournamentState.status === "finished" && Array.isArray(tournamentState.knockoutRounds) && tournamentState.knockoutRounds.length > 0) {
      const fr = tournamentState.knockoutRounds[tournamentState.knockoutRounds.length - 1];
      const fw = fr && fr[0] && fr[0].winner;
      if (fw) champBadge = `<span class="group-badge" style="color:#0d1117;background:var(--accent-gold);font-weight:700;">🏆 Champion: ${esc(fw)}</span>`;
    }
    if (elMeta) {
      elMeta.innerHTML = `
        <span class="group-badge">${tournamentState.format === "groups" ? "Groups + Knockout" : "Direct Knockout"}</span>
        <span class="group-badge" style="color:var(--accent-gold);">${esc(String(tournamentState.status || "").toUpperCase())}</span>
        ${champBadge}
      `;
    }

    const liveByFixture = {};
    Object.entries(boardStates).forEach(([bid, st]) => {
      if (st && st.active && st.tournamentMatchId) {
        liveByFixture[st.tournamentMatchId] = { boardId: bid, state: st };
      }
    });

    if (tournamentState.format === "groups" && elGroups && App.renderGroupsInto) {
      App.renderGroupsInto(elGroups, tournamentState, { readOnly: true, liveByFixture });
    } else if (elGroups) {
      elGroups.style.display = "none";
    }

    if ((tournamentState.status === "knockout" || tournamentState.status === "finished" || tournamentState.format === "direct_knockout" || tournamentState.format === "knockout") && elBracketWrap && App.renderBracketInto) {
      elBracketWrap.style.display = "block";
      App.renderBracketInto(elBracketView, tournamentState, { readOnly: true, liveByFixture });
    } else if (elBracketWrap) {
      elBracketWrap.style.display = "none";
    }

    if (tournamentState.repechageConfig && tournamentState.repechageConfig.enabled && Array.isArray(tournamentState.repechageRounds) && tournamentState.repechageRounds.length > 0 && elRepWrap && App.renderRepechageInto) {
      elRepWrap.style.display = "block";
      App.renderRepechageInto(elRepView, tournamentState, { readOnly: true, liveByFixture });
    } else if (elRepWrap) {
      elRepWrap.style.display = "none";
    }
  }

  // View mode tabs (All | Live Boards | Standings & Bracket)
  const tabAll = document.getElementById("ov-tab-all");
  const tabBoards = document.getElementById("ov-tab-boards");
  const tabBracket = document.getElementById("ov-tab-bracket");
  const setViewMode = (mode) => {
    if (ovScreen) ovScreen.dataset.view = mode;
    [
      [tabAll, "all"],
      [tabBoards, "boards"],
      [tabBracket, "bracket"]
    ].forEach(([el, m]) => {
      if (el) el.classList.toggle("active", mode === m);
    });
  };
  if (tabAll) tabAll.onclick = () => setViewMode("all");
  if (tabBoards) tabBoards.onclick = () => setViewMode("boards");
  if (tabBracket) tabBracket.onclick = () => setViewMode("bracket");
  setViewMode("all");

  const fsBtn = document.getElementById("ov-btn-fullscreen");
  if (fsBtn) {
    fsBtn.addEventListener("click", () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
      else document.exitFullscreen().catch(() => {});
    });
  }

  sync.onBoardConfig((cfg) => {
    if (cfg && Array.isArray(cfg.boards)) {
      boardConfig = cfg;
      renderBoards();
    }
  });
  sync.onAllBoards((st, bid) => {
    boardStates[bid] = st;
    renderBoards();
    renderTournament();
  });
  sync.onTournamentState((tState) => {
    tournamentState = tState || null;
    renderTournament();
  });

  renderBoards();
  renderTournament();
  sync.request(null);
};
