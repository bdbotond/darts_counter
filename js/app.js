// Application core, router, multi-board manager, and state namespace
window.App = {
  sync: null,
  boards: {},
  boardCount: 1,
  focusedBoardId: "1",
  inspectorBoardId: "1",
  pendingTournamentMatch: null,
  views: null,
  navBtns: null,

  makeEmptyBoard: function(id) {
    const bid = String(id || "1");
    return {
      id: bid,
      label: `Board ${bid}`,
      match: null,
      tournamentMatchId: null,
      tournamentMatch: null,
      stageName: null,
      isTournamentMatch: false,
      bullOffThrows: [],
      camera: { capturedDarts: 0, thumbs: [null, null, null], visitKey: "" }
    };
  },

  ensureBoards: function(count, opts = {}) {
    const target = Math.max(1, Math.min(8, parseInt(count, 10) || 1));
    for (let i = 1; i <= target; i++) {
      const id = String(i);
      if (!App.boards[id]) App.boards[id] = App.makeEmptyBoard(id);
    }
    const maxExisting = Math.max(target, ...Object.keys(App.boards).map(k => parseInt(k, 10) || 1));
    let effectiveTarget = target;
    for (let i = maxExisting; i > target; i--) {
      const id = String(i);
      if (App.boards[id] && App.boards[id].match) {
        // Never remove a board that still has an active match
        effectiveTarget = Math.max(target, i);
        break;
      }
      delete App.boards[id];
    }
    App.boardCount = effectiveTarget;
    if (!App.boards[App.focusedBoardId]) App.focusedBoardId = "1";
    if (!App.boards[App.inspectorBoardId]) App.inspectorBoardId = "1";
    if (App.activeTournament && typeof App.activeTournament === "object") {
      App.activeTournament.boardCount = App.boardCount;
    }
    if (!opts.silent) {
      App.saveActiveBoardsToStorage();
      App.broadcastBoardConfig();
      if (App.sync && App.activeTournament) App.broadcastTournamentState();
    }
    return App.boardCount;
  },

  getBoard: function(boardId) {
    const bid = String(boardId || App.focusedBoardId || "1");
    if (!App.boards[bid]) App.boards[bid] = App.makeEmptyBoard(bid);
    return App.boards[bid];
  },

  getBoardIds: function() {
    const ids = [];
    for (let i = 1; i <= App.boardCount; i++) ids.push(String(i));
    return ids;
  },

  getBoardConfigPayload: function() {
    return {
      boardCount: App.boardCount,
      boards: App.getBoardIds().map(id => {
        const b = App.getBoard(id);
        return { id: b.id, label: b.label };
      })
    };
  },

  getBoardStatePayload: function(boardId) {
    const board = App.getBoard(boardId);
    if (!board || !board.match) {
      return {
        active: false,
        boardId: board ? board.id : String(boardId || "1"),
        boardLabel: board ? board.label : `Board ${boardId || "1"}`
      };
    }
    const base = board.match.getStatePayload();
    return {
      ...base,
      active: true,
      boardId: board.id,
      boardLabel: board.label,
      stageName: board.stageName || "",
      tournamentMatchId: board.tournamentMatchId || null,
      isTournamentMatch: Boolean(board.isTournamentMatch),
      bullOffThrows: Array.isArray(board.bullOffThrows) ? [...board.bullOffThrows] : []
    };
  },

  broadcastBoardConfig: function() {
    if (App.sync && typeof App.sync.broadcastBoardConfig === "function") {
      App.sync.broadcastBoardConfig(App.getBoardConfigPayload());
    }
  },

  broadcastBoardState: function(boardId) {
    if (!App.sync) return;
    const bid = String(boardId || App.focusedBoardId || "1");
    App.sync.broadcast(App.getBoardStatePayload(bid), bid);
  },

  broadcastAllBoards: function() {
    if (!App.sync) return;
    App.getBoardIds().forEach(id => App.broadcastBoardState(id));
  },

  broadcastTournamentState: function() {
    if (!App.sync || typeof App.sync.broadcastTournament !== "function") return;
    if (App.activeTournament && typeof App.activeTournament.getOverviewSnapshot === "function") {
      App.sync.broadcastTournament(App.activeTournament.getOverviewSnapshot());
    } else {
      App.sync.broadcastTournament(null);
    }
  },

  saveActiveBoardsToStorage: function() {
    if (typeof localStorage === "undefined") return;
    try {
      const boardsData = {};
      App.getBoardIds().forEach(id => {
        const b = App.boards[id];
        if (!b || !b.match) return;
        boardsData[id] = {
          match: typeof b.match.toJSON === "function" ? b.match.toJSON() : b.match,
          tournamentMatchId: b.tournamentMatchId || null,
          stageName: b.stageName || null,
          isTournamentMatch: Boolean(b.isTournamentMatch),
          bullOffThrows: Array.isArray(b.bullOffThrows) ? [...b.bullOffThrows] : []
        };
      });
      const payload = {
        version: 1,
        tournamentId: App.activeTournament ? App.activeTournament.id : null,
        boardCount: App.boardCount,
        focusedBoardId: App.focusedBoardId,
        boards: boardsData
      };
      localStorage.setItem("darts_active_boards", JSON.stringify(payload));
    } catch (e) {
      if (typeof document !== "undefined") {
        const warn = document.getElementById("host-storage-warning");
        if (warn) warn.style.display = "block";
      }
    }
  },

  loadActiveBoardsFromStorage: function() {
    if (typeof localStorage === "undefined") return;
    try {
      const raw = localStorage.getItem("darts_active_boards");
      const defaultCount = App.activeTournament ? (App.activeTournament.boardCount || 1) : 1;
      if (!raw) {
        App.ensureBoards(defaultCount, { silent: true });
        return;
      }
      const data = JSON.parse(raw);
      if (!data || typeof data !== "object") {
        App.ensureBoards(defaultCount, { silent: true });
        return;
      }
      const savedCount = Math.max(1, Math.min(8, parseInt(data.boardCount, 10) || defaultCount));
      App.ensureBoards(App.activeTournament ? Math.max(savedCount, App.activeTournament.boardCount || 1) : savedCount, { silent: true });
      const savedBoards = data.boards && typeof data.boards === "object" ? data.boards : {};
      Object.entries(savedBoards).forEach(([id, entry]) => {
        if (!entry || !entry.match || typeof window.DartsMatch?.fromJSON !== "function") return;
        const hydrated = window.DartsMatch.fromJSON(entry.match);
        if (!hydrated) return;
        let linkedTm = null;
        if (entry.isTournamentMatch) {
          if (!App.activeTournament || data.tournamentId !== App.activeTournament.id) return;
          linkedTm = App.activeTournament.findMatch(entry.tournamentMatchId);
          const p = hydrated.players || [hydrated.p1, hydrated.p2];
          if (!linkedTm || hydrated._recordedToTournament || linkedTm.player1 !== p[0] || linkedTm.player2 !== p[1]) return;
        }
        const board = App.getBoard(id);
        board.match = hydrated;
        board.tournamentMatchId = entry.tournamentMatchId || null;
        board.tournamentMatch = linkedTm;
        board.stageName = entry.stageName || (linkedTm ? linkedTm.stageName : null);
        board.isTournamentMatch = Boolean(entry.isTournamentMatch);
        board.bullOffThrows = Array.isArray(entry.bullOffThrows) ? [...entry.bullOffThrows] : [];
      });
      if (data.focusedBoardId && App.boards[String(data.focusedBoardId)]) {
        App.focusedBoardId = String(data.focusedBoardId);
      }
    } catch (e) {
      App.ensureBoards(App.activeTournament ? (App.activeTournament.boardCount || 1) : 1, { silent: true });
    }
  },

  findBoardByTournamentMatch: function(matchId) {
    if (!matchId) return null;
    for (const id of App.getBoardIds()) {
      const b = App.boards[id];
      if (b && b.match && b.tournamentMatchId === matchId) return id;
    }
    return null;
  },

  findLiveDownstreamBoards: function(tournamentMatch) {
    if (!tournamentMatch || !tournamentMatch.stage || tournamentMatch.stage === "group") return [];
    const names = new Set([tournamentMatch.player1, tournamentMatch.player2].filter(Boolean));
    const hits = [];
    for (const id of App.getBoardIds()) {
      const b = App.boards[id];
      if (!b || !b.match || !b.isTournamentMatch || !b.tournamentMatch) continue;
      if (b.tournamentMatchId === tournamentMatch.id) continue;
      if (b.tournamentMatch.stage === "group") continue;
      if (names.has(b.tournamentMatch.player1) || names.has(b.tournamentMatch.player2)) {
        hits.push(id);
      }
    }
    return hits;
  },

  findBusyPlayers: function(players, excludeBoardId = null) {
    const busy = [];
    const targetSet = new Set((players || []).filter(Boolean));
    for (const id of App.getBoardIds()) {
      if (excludeBoardId && id === String(excludeBoardId)) continue;
      const b = App.boards[id];
      if (!b || !b.match || b.match.isFinished) continue;
      const activePlayers = App.getMatchPlayers(b.match);
      activePlayers.forEach(p => {
        if (targetSet.has(p)) busy.push({ player: p, boardId: id });
      });
    }
    return busy;
  },

  findFirstFreeBoard: function() {
    for (const id of App.getBoardIds()) {
      const b = App.boards[id];
      if (!b || !b.match) return id;
    }
    return null;
  },

  hasActiveGroupMatches: function() {
    for (const id of App.getBoardIds()) {
      const b = App.boards[id];
      if (b && b.match && b.isTournamentMatch && b.tournamentMatch && b.tournamentMatch.stage === "group") {
        return true;
      }
    }
    return false;
  },

  commitBoardUpdate: function(boardId, opts = {}) {
    const bid = String(boardId || App.focusedBoardId || "1");
    App.saveActiveBoardsToStorage();
    App.broadcastBoardState(bid);

    if (typeof document !== "undefined") {
      const dashEl = document.getElementById("view-tournament-dashboard");
      if (dashEl && dashEl.style.display !== "none") {
        if (opts.refreshDashboard && App.renderTournamentDashboard) {
          App.renderTournamentDashboard();
        } else if (App.renderTournamentBoardsStrip) {
          App.renderTournamentBoardsStrip();
        }
      }
      const scorerEl = document.getElementById("view-scorer");
      if (scorerEl && scorerEl.style.display !== "none") {
        if (bid === App.focusedBoardId && App.renderScorer) {
          App.renderScorer({ skipBroadcast: true });
        } else if (App.renderScorerBoardSwitcher) {
          App.renderScorerBoardSwitcher();
        }
      }
      if (bid === App.inspectorBoardId && App.renderInspectorScore) {
        App.renderInspectorScore(App.getBoardStatePayload(bid));
      }
    }
  },

  startMatchOnBoard: function(boardId, config, tournamentMatch = null, opts = {}) {
    const bid = String(boardId || App.focusedBoardId || "1");
    const board = App.getBoard(bid);
    board.match = new DartsMatch(config);
    board.tournamentMatch = tournamentMatch || null;
    board.tournamentMatchId = tournamentMatch ? tournamentMatch.id : null;
    board.stageName = tournamentMatch ? (tournamentMatch.stageName || tournamentMatch.groupId || "Tournament") : (config.stageName || null);
    board.isTournamentMatch = Boolean(tournamentMatch);
    board.bullOffThrows = [];
    board.camera = { capturedDarts: 0, thumbs: [null, null, null], visitKey: board.match.getActiveVisitKey() };

    App.commitBoardUpdate(bid, { refreshDashboard: true });
    if (App.activeTournament) App.broadcastTournamentState();

    if (!opts.stayOnDashboard) {
      App.focusBoard(bid, true);
    }
  },

  focusBoard: function(boardId, openScorer = true) {
    const bid = String(boardId || "1");
    const board = App.getBoard(bid);
    App.focusedBoardId = bid;
    if (App.resetKeypad) App.resetKeypad();
    if (typeof document !== "undefined") {
      const numInput = document.getElementById("input-numeric-score");
      if (numInput) numInput.value = "";
      if (App.closeDoubleAttemptsModal) App.closeDoubleAttemptsModal();
      ["modal-double-attempts", "modal-bull-off", "modal-match-finish"].forEach(id => {
        const m = document.getElementById(id);
        if (m) m.style.display = "none";
      });
      const badge = document.getElementById("tournament-context-badge");
      if (badge) {
        if (board.isTournamentMatch && board.tournamentMatch) {
          badge.textContent = `Tournament: ${board.tournamentMatch.player1} vs ${board.tournamentMatch.player2}`;
          badge.style.display = "inline-flex";
        } else {
          badge.style.display = "none";
        }
      }
      if (board.match) {
        App.updateMatchInfoBadge(board.match);
      }
      if (App.updateCameraBadge) {
        App.updateCameraBadge({
          boardId: bid,
          visitKey: board.match ? board.match.getActiveVisitKey() : "",
          capturedDarts: board.camera ? board.camera.capturedDarts : 0,
          thumbs: board.camera ? board.camera.thumbs : [null, null, null]
        });
      }
      if (openScorer && App.views) {
        App.showView("scorer");
      } else if (App.views && App.views.scorer && App.views.scorer.style.display !== "none" && App.renderScorer) {
        App.renderScorer({ skipBroadcast: true });
      }
    }
  },

  confirmFinishBoard: function(boardId) {
    const bid = String(boardId || App.focusedBoardId || "1");
    const board = App.boards[bid];
    if (!board || !board.match || !board.match.isFinished) return false;

    const match = board.match;
    if (board.isTournamentMatch && board.tournamentMatchId && App.activeTournament && !match._recordedToTournament) {
      const liveTm = App.activeTournament.findMatch(board.tournamentMatchId);
      const mPlayers = App.getMatchPlayers(match);
      if (liveTm && liveTm.player1 === mPlayers[0] && liveTm.player2 === mPlayers[1]) {
        App.activeTournament.recordMatchResult(board.tournamentMatchId, {
          winner: match.winner,
          legsP1: match.legsP1,
          legsP2: match.legsP2,
          p1Stats: match.getPlayerStats(0),
          p2Stats: match.getPlayerStats(1),
          throws: match.getMatchThrows(),
          startingScore: match.startingScore,
          doubleOut: match.doubleOut
        });
        match._recordedToTournament = true;
        if (App.saveTournamentToStorage) App.saveTournamentToStorage();
      }
    }

    if (App.saveRecentMatchHistory) {
      App.saveRecentMatchHistory(match, board);
    }

    const wasTournament = Boolean(board.isTournamentMatch && App.activeTournament);
    board.match = null;
    board.tournamentMatch = null;
    board.tournamentMatchId = null;
    board.stageName = null;
    board.isTournamentMatch = false;
    board.bullOffThrows = [];
    board.camera = { capturedDarts: 0, thumbs: [null, null, null], visitKey: "" };

    App.saveActiveBoardsToStorage();
    App.broadcastBoardState(bid);
    App.broadcastTournamentState();

    if (typeof document !== "undefined") {
      if (bid === App.inspectorBoardId && App.renderInspectorScore) {
        App.renderInspectorScore(App.getBoardStatePayload(bid));
      }
      const scorerEl = document.getElementById("view-scorer");
      if (bid === App.focusedBoardId && scorerEl && scorerEl.style.display !== "none") {
        const modal = document.getElementById("modal-match-finish");
        if (modal) modal.style.display = "none";
        const badge = document.getElementById("tournament-context-badge");
        if (badge) badge.style.display = "none";
        App.showView(wasTournament ? "tourneyDash" : "home");
      } else {
        if (scorerEl && scorerEl.style.display !== "none" && App.renderScorerBoardSwitcher) {
          App.renderScorerBoardSwitcher();
        }
        const dashEl = document.getElementById("view-tournament-dashboard");
        if (dashEl && dashEl.style.display !== "none" && App.renderTournamentDashboard) {
          App.renderTournamentDashboard();
        }
      }
    }
    return true;
  },

  exitBoardMatch: function(boardId, recordIfUnrecorded) {
    const bid = String(boardId || App.focusedBoardId || "1");
    const board = App.boards[bid];
    if (!board || !board.match) {
      if (typeof document !== "undefined" && App.views && App.views.scorer && App.views.scorer.style.display !== "none") {
        App.showView(App.activeTournament ? "tourneyDash" : "home");
      }
      return;
    }
    if (recordIfUnrecorded && board.match.isFinished) {
      App.confirmFinishBoard(bid);
      return;
    }
    const wasTournament = Boolean(board.isTournamentMatch && App.activeTournament);
    board.match = null;
    board.tournamentMatch = null;
    board.tournamentMatchId = null;
    board.stageName = null;
    board.isTournamentMatch = false;
    board.bullOffThrows = [];
    board.camera = { capturedDarts: 0, thumbs: [null, null, null], visitKey: "" };

    App.saveActiveBoardsToStorage();
    App.broadcastBoardState(bid);
    App.broadcastTournamentState();

    if (typeof document !== "undefined") {
      if (bid === App.inspectorBoardId && App.renderInspectorScore) {
        App.renderInspectorScore(App.getBoardStatePayload(bid));
      }
      const scorerEl = document.getElementById("view-scorer");
      if (bid === App.focusedBoardId && scorerEl && scorerEl.style.display !== "none") {
        ["modal-match-finish", "modal-bull-off"].forEach(id => {
          const m = document.getElementById(id);
          if (m) m.style.display = "none";
        });
        const badge = document.getElementById("tournament-context-badge");
        if (badge) badge.style.display = "none";
        App.showView(wasTournament ? "tourneyDash" : "home");
      } else {
        if (scorerEl && scorerEl.style.display !== "none" && App.renderScorerBoardSwitcher) {
          App.renderScorerBoardSwitcher();
        }
        const dashEl = document.getElementById("view-tournament-dashboard");
        if (dashEl && dashEl.style.display !== "none" && App.renderTournamentDashboard) {
          App.renderTournamentDashboard();
        }
      }
    }
  },

  // --- Shared URL & Board-Picker Client Helpers ---
  getUrlBoardId: function() {
    if (typeof location === "undefined") return null;
    const raw = new URLSearchParams(location.search).get("board");
    if (!raw) return null;
    const n = parseInt(raw, 10);
    if (String(n) === String(raw).trim() && n >= 1 && n <= 8) return String(n);
    return null;
  },

  setUrlBoardParam: function(boardId) {
    if (typeof window === "undefined" || !window.history || typeof window.history.replaceState !== "function") return;
    try {
      const url = new URL(window.location.href);
      if (boardId) url.searchParams.set("board", String(boardId));
      else url.searchParams.delete("board");
      window.history.replaceState({}, "", url.toString());
    } catch (e) {}
  },

  buildDeviceUrl: function(baseUrl, screen, boardId) {
    try {
      const u = new URL(baseUrl);
      u.searchParams.set("screen", screen);
      if (boardId) u.searchParams.set("board", String(boardId));
      else u.searchParams.delete("board");
      return u.toString();
    } catch (e) {
      const root = String(baseUrl || "").split("?")[0];
      return boardId ? `${root}?screen=${encodeURIComponent(screen)}&board=${encodeURIComponent(boardId)}` : `${root}?screen=${encodeURIComponent(screen)}`;
    }
  },

  initBoardClient: function(sync, opts = {}) {
    const screenName = opts.screen || "remote";
    const badgeEls = (opts.badgeEls || []).filter(Boolean);
    const pickerEl = typeof document !== "undefined" ? document.getElementById("board-picker-overlay") : null;
    const pickerList = typeof document !== "undefined" ? document.getElementById("board-picker-list") : null;
    const pickerNotice = typeof document !== "undefined" ? document.getElementById("board-picker-notice") : null;
    const pickerOverviewLink = typeof document !== "undefined" ? document.getElementById("board-picker-overview-link") : null;

    let currentBoardId = App.getUrlBoardId();
    let hadExplicitUrlBoard = Boolean(currentBoardId);
    let boardConfig = { boardCount: 1, boards: [{ id: "1", label: "Board 1" }] };
    let pickerOpen = false;
    const boardStates = {};

    if (pickerOverviewLink) {
      pickerOverviewLink.style.display = opts.showOverviewLink ? "inline-flex" : "none";
      pickerOverviewLink.onclick = () => {
        window.location.href = App.buildDeviceUrl(window.location.href, "overview", null);
      };
    }

    function updateBadges() {
      const show = boardConfig.boardCount > 1;
      badgeEls.forEach(el => {
        el.textContent = currentBoardId ? `Board ${currentBoardId} ▾` : "Select Board ▾";
        el.style.display = show ? "inline-flex" : "none";
      });
    }

    function renderPickerCards() {
      if (!pickerList) return;
      const esc = App.escapeHtml;
      pickerList.innerHTML = "";
      const boards = Array.isArray(boardConfig.boards) && boardConfig.boards.length
        ? boardConfig.boards
        : [{ id: "1", label: "Board 1" }];
      boards.forEach(b => {
        const st = boardStates[b.id];
        const card = document.createElement("button");
        card.type = "button";
        card.className = "board-picker-card" + (currentBoardId === b.id ? " active" : "");
        let statusHtml = `<div class="bp-card-sub">Idle — Waiting for match</div>`;
        if (st && st.active && st.id) {
          const summary = App.formatMatchScoreSummary(st);
          const stage = st.stageName ? `<span class="bp-stage">${esc(st.stageName)}</span>` : "";
          statusHtml = `<div class="bp-card-match">${esc(summary)}</div><div class="bp-card-sub">${stage} ${st.isFinished ? "🏆 Finished" : "🟢 Live"}</div>`;
        }
        card.innerHTML = `
          <div class="bp-card-title">${esc(b.label || `Board ${b.id}`)}</div>
          ${statusHtml}
        `;
        card.addEventListener("click", () => selectBoard(b.id, true));
        pickerList.appendChild(card);
      });
    }

    function openPicker(noticeMsg = "") {
      pickerOpen = true;
      if (pickerNotice) {
        pickerNotice.textContent = noticeMsg;
        pickerNotice.style.display = noticeMsg ? "block" : "none";
      }
      renderPickerCards();
      if (pickerEl) pickerEl.style.display = "flex";
      if (sync.serverAvailable && typeof fetch === "function") {
        fetch((sync.serverBase || "") + "/api/state", { cache: "no-store" })
          .then(res => (res.ok ? res.json() : null))
          .then(data => {
            if (!data || !data.boards || typeof data.boards !== "object") return;
            Object.entries(data.boards).forEach(([bid, st]) => {
              boardStates[bid] = st;
            });
            if (pickerOpen) renderPickerCards();
          })
          .catch(() => {});
      }
    }

    function closePicker() {
      pickerOpen = false;
      if (pickerEl) pickerEl.style.display = "none";
    }

    function selectBoard(bid, explicit = false) {
      const target = String(bid);
      const changed = currentBoardId !== target;
      currentBoardId = target;
      if (explicit) {
        hadExplicitUrlBoard = true;
        App.setUrlBoardParam(target);
      }
      closePicker();
      updateBadges();
      sync.setBoard(target);
      if (changed && typeof opts.onBoardChange === "function") {
        opts.onBoardChange(target);
      }
    }

    badgeEls.forEach(el => {
      el.addEventListener("click", () => openPicker(""));
    });

    const closeBtn = typeof document !== "undefined" ? document.getElementById("btn-close-board-picker") : null;
    if (closeBtn) {
      closeBtn.addEventListener("click", () => {
        if (currentBoardId) closePicker();
      });
    }

    sync.onAllBoards((payload, bid) => {
      boardStates[bid] = payload;
      if (pickerOpen) renderPickerCards();
    });

    sync.onBoardConfig((cfg) => {
      if (!cfg || !Array.isArray(cfg.boards)) return;
      boardConfig = cfg;
      const validIds = cfg.boards.map(b => String(b.id));
      if (currentBoardId && !validIds.includes(currentBoardId)) {
        const removed = currentBoardId;
        currentBoardId = null;
        if (cfg.boardCount <= 1) {
          selectBoard("1", false);
        } else {
          sync.setBoard(null);
          openPicker(`Board ${removed} was removed. Select an active board:`);
        }
        return;
      }
      if (!currentBoardId) {
        if (cfg.boardCount <= 1) {
          selectBoard("1", false);
        } else {
          openPicker("");
        }
      } else if (!hadExplicitUrlBoard && cfg.boardCount > 1) {
        updateBadges();
      } else {
        updateBadges();
      }
      if (pickerOpen) renderPickerCards();
    });

    if (currentBoardId) {
      sync.setBoard(currentBoardId);
      updateBadges();
      if (typeof opts.onBoardChange === "function") opts.onBoardChange(currentBoardId);
    } else {
      sync.request(null);
      updateBadges();
    }

    return {
      getBoardId: () => currentBoardId || "1",
      hasSelectedBoard: () => Boolean(currentBoardId),
      openPicker,
      selectBoard
    };
  },

  escapeHtml: function(str) {
    return String(str ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  },

  applyTheme: function(theme) {
    const isLight = theme === "light";
    if (document.documentElement) {
      if (isLight) document.documentElement.dataset.theme = "light";
      else delete document.documentElement.dataset.theme;
    }
    try { localStorage.setItem("darts_theme", isLight ? "light" : "dark"); } catch (e) {}
    const btn = document.getElementById("btn-theme-toggle");
    if (btn) btn.textContent = isLight ? "🌙 Dark" : "☀️ Light";
    ["modal-match-finish-chart", "stats-match-chart"].forEach(id => {
      const el = document.getElementById(id);
      if (el && typeof el._rerenderPlot === "function") el._rerenderPlot();
    });
  },

  toggleTheme: function() {
    const isLight = document.documentElement && document.documentElement.dataset.theme === "light";
    App.applyTheme(isLight ? "dark" : "light");
  },

  getMatchPlayers: function(obj) {
    if (obj && Array.isArray(obj.players) && obj.players.length >= 2) return obj.players;
    return [(obj && obj.player1) || "Player 1", (obj && obj.player2) || "Player 2"];
  },

  getMatchLegs: function(obj) {
    const players = App.getMatchPlayers(obj);
    if (obj && Array.isArray(obj.legsWon) && obj.legsWon.length === players.length) return obj.legsWon;
    return players.map((_, i) => (i === 0 ? ((obj && obj.legsP1) || 0) : (i === 1 ? ((obj && obj.legsP2) || 0) : 0)));
  },

  getMatchPlayerStats: function(obj) {
    const players = App.getMatchPlayers(obj);
    if (obj && Array.isArray(obj.playerStats) && obj.playerStats.length === players.length) return obj.playerStats;
    return players.map((_, i) => (i === 0 ? ((obj && obj.p1Stats) || {}) : (i === 1 ? ((obj && obj.p2Stats) || {}) : {})));
  },

  formatMatchScoreSummary: function(obj) {
    const players = App.getMatchPlayers(obj);
    const legs = App.getMatchLegs(obj);
    if (players.length === 2) {
      return `${players[0]} ${legs[0] ?? 0} - ${legs[1] ?? 0} ${players[1]}`;
    }
    return players.map((name, i) => `${name} (${legs[i] ?? 0})`).join(" • ");
  },

  getPlayerColors: function(count, isLight) {
    const base = isLight
      ? ["#d93025", "#1f8a3b", "#1a73e8", "#9334e6", "#e37400", "#c2185b", "#00897b", "#5c6bc0"]
      : ["#f2b84b", "#3fb68b", "#58a6ff", "#d2a8ff", "#f778ba", "#ffa657", "#56d4dd", "#a371f7"];
    const out = [];
    for (let i = 0; i < count; i++) {
      if (i < base.length) out.push(base[i]);
      else {
        const hue = (i * 137.508) % 360;
        out.push(isLight ? `hsl(${hue.toFixed(0)}, 68%, 42%)` : `hsl(${hue.toFixed(0)}, 75%, 65%)`);
      }
    }
    return out;
  },

  updateMatchInfoBadge: function(match) {
    if (!match || typeof document === "undefined") return;
    const players = App.getMatchPlayers(match);
    const starterName = players[match.startingPlayer] || players[0];
    const countPrefix = players.length > 2 ? `${players.length}P • ` : "";
    let info = `${countPrefix}${match.startingScore} ${match.doubleOut ? "Double Out" : "Single Out"} (First to ${match.legsToWin}) • ${starterName} starts`;
    if (match.bullOffAfterRounds > 0) info += ` • Bull-off R${match.bullOffAfterRounds}`;
    const badge = document.getElementById("match-info-badge");
    if (badge) badge.textContent = info;
  },

  showView: function(viewName) {
    Object.values(App.views).forEach(v => v.style.display = "none");
    Object.values(App.navBtns).forEach(b => b.classList.remove("active"));
    if (App.views[viewName]) App.views[viewName].style.display = "block";

    if (viewName === "home") {
      App.navBtns.home.classList.add("active");
      const tourneyBtn = document.getElementById("btn-start-tourney-setup");
      if (tourneyBtn) {
        tourneyBtn.textContent = App.activeTournament ? "Continue Tournament" : "Create Tournament";
      }
    }
    else if (viewName === "matchSetup" || viewName === "scorer") App.navBtns.quickMatch.classList.add("active");
    else if (viewName === "tourneySetup" || viewName === "tourneyDash") App.navBtns.tournament.classList.add("active");
    else if (viewName === "inspector" && App.navBtns.inspector) App.navBtns.inspector.classList.add("active");

    if (viewName !== "scorer") {
      if (App.closeDoubleAttemptsModal) App.closeDoubleAttemptsModal();
      ["modal-match-finish", "modal-bull-off", "modal-double-attempts"].forEach(id => {
        const m = document.getElementById(id);
        if (m) m.style.display = "none";
      });
    }

    if (App.setInspectorActive) App.setInspectorActive(viewName === "inspector");

    if (viewName === "tourneyDash" && App.activeTournament && App.renderTournamentDashboard) {
      App.renderTournamentDashboard();
    } else if (viewName === "scorer" && App.renderScorer) {
      App.renderScorer({ skipBroadcast: true });
    }

    if (App.activeTournament && (viewName === "tourneyDash" || viewName === "scorer")) {
      App.navBtns.midStats.style.display = "inline-flex";
    } else {
      App.navBtns.midStats.style.display = "none";
    }
  },

  openConnectPhoneModal: function(initialBoardId = null, initialTab = "remote") {
    const modal = document.getElementById("modal-connect-phone");
    if (!modal) return;
    modal.style.display = "flex";
    const modalSeq = (App._connectModalSeq = (App._connectModalSeq || 0) + 1);

    const qrImg = document.getElementById("phone-qr-img");
    const activeLabel = document.getElementById("phone-qr-active-label");
    const urlsContainer = document.getElementById("phone-urls-list");
    const offlineNotice = document.getElementById("phone-connect-offline");
    const onlineContent = document.getElementById("phone-connect-online");
    const fileTip = document.getElementById("phone-file-protocol-tip");
    const cameraTip = document.getElementById("phone-camera-tip");
    const boardPills = document.getElementById("phone-board-pills");
    const tabRemote = document.getElementById("tab-qr-remote");
    const tabDisplay = document.getElementById("tab-qr-display");
    const tabOverview = document.getElementById("tab-qr-overview");
    const tabCamera = document.getElementById("tab-qr-camera");

    let currentMode = (typeof initialTab === "string" && ["remote", "display", "overview", "camera"].includes(initialTab))
      ? initialTab
      : "remote";
    const validInitBoard = (typeof initialBoardId === "string" || typeof initialBoardId === "number")
      ? String(initialBoardId)
      : null;
    let selectedBoardId = validInitBoard || (App.boardCount > 1 ? App.focusedBoardId : "1");
    let cachedBase = "";
    let cachedData = null;

    function renderBoardPills() {
      if (!boardPills) return;
      if (App.boardCount <= 1 || currentMode === "overview") {
        boardPills.style.display = "none";
        return;
      }
      boardPills.style.display = "flex";
      boardPills.innerHTML = "";
      const ids = App.getBoardIds();
      [...ids, ""].forEach(bid => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "btn btn-sm " + (selectedBoardId === bid ? "btn-gold" : "btn-secondary");
        btn.textContent = bid ? `Board ${bid}` : "Board Picker";
        btn.addEventListener("click", () => {
          selectedBoardId = bid;
          renderActiveTab();
        });
        boardPills.appendChild(btn);
      });
    }

    function renderActiveTab() {
      if (!cachedData) return;
      const base = cachedBase;
      const data = cachedData;

      if (offlineNotice) offlineNotice.style.display = "none";
      if (onlineContent) onlineContent.style.display = "block";
      if (fileTip) {
        fileTip.style.display = (window.location && window.location.protocol === "file:") ? "block" : "none";
      }
      if (cameraTip) {
        cameraTip.style.display = (currentMode === "camera") ? "block" : "none";
      }

      [
        [tabRemote, "remote"],
        [tabDisplay, "display"],
        [tabOverview, "overview"],
        [tabCamera, "camera"]
      ].forEach(([el, mode]) => {
        if (el) el.classList.toggle("active", currentMode === mode);
      });

      renderBoardPills();

      function setActiveUrl(url) {
        if (qrImg) qrImg.src = `${base}/api/qr?data=${encodeURIComponent(url)}`;
        if (activeLabel) activeLabel.textContent = `Active QR: ${url}`;
        if (urlsContainer) {
          urlsContainer.querySelectorAll(".phone-url-row").forEach(r => {
            r.classList.toggle("active-url-row", r.dataset.url === url);
          });
        }
      }

      const boardParam = (App.boardCount > 1 || selectedBoardId !== "1") ? (selectedBoardId || null) : "1";
      let rawUrls = [];
      if (currentMode === "camera") {
        rawUrls = data.cameraUrls || data.cameraHttpUrls || [`http://localhost:${data.port || 8000}/?screen=camera`];
      } else if (currentMode === "display") {
        rawUrls = data.displayUrls || [`http://localhost:${data.port || 8000}/?screen=display`];
      } else if (currentMode === "overview") {
        rawUrls = data.overviewUrls || [`http://localhost:${data.port || 8000}/?screen=overview`];
      } else {
        rawUrls = data.urls || [`http://localhost:${data.port || 8000}/?screen=remote`];
      }

      const urls = rawUrls.map(u => {
        if (currentMode === "overview") return App.buildDeviceUrl(u, "overview", null);
        return App.buildDeviceUrl(u, currentMode, boardParam);
      });
      setActiveUrl(urls[0]);

      if (urlsContainer) {
        urlsContainer.innerHTML = "";
        urls.forEach(u => {
          const row = document.createElement("div");
          row.className = "phone-url-row" + (u === urls[0] ? " active-url-row" : "");
          row.dataset.url = u;
          row.innerHTML = `
            <div style="flex:1; cursor:pointer;" class="phone-url-select" title="Click to display this QR code">
              <a href="${u}" target="_blank" class="phone-url-link">${u}</a>
            </div>
            <button class="btn btn-primary btn-sm btn-select-qr" style="padding: 0.2rem 0.6rem; font-size: 0.8rem;">Show QR</button>
            <button class="btn btn-secondary btn-sm btn-copy-url" data-url="${u}" style="padding: 0.2rem 0.6rem; font-size: 0.8rem;">📋 Copy</button>
          `;
          const copyBtn = row.querySelector(".btn-copy-url");
          copyBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const markCopied = () => {
              copyBtn.textContent = "✓ Copied!";
              setTimeout(() => copyBtn.textContent = "📋 Copy", 1500);
            };
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(u).then(markCopied).catch(() => {});
            } else {
              const ta = document.createElement("textarea");
              ta.value = u;
              ta.style.position = "fixed";
              ta.style.opacity = "0";
              document.body.appendChild(ta);
              ta.select();
              try {
                if (document.execCommand("copy")) markCopied();
              } catch (err) {}
              ta.remove();
            }
          });
          row.querySelector(".btn-select-qr").addEventListener("click", () => setActiveUrl(u));
          row.querySelector(".phone-url-select").addEventListener("click", () => setActiveUrl(u));
          urlsContainer.appendChild(row);
        });
      }
    }

    if (tabRemote) tabRemote.onclick = () => { currentMode = "remote"; renderActiveTab(); };
    if (tabDisplay) tabDisplay.onclick = () => { currentMode = "display"; renderActiveTab(); };
    if (tabOverview) tabOverview.onclick = () => { currentMode = "overview"; renderActiveTab(); };
    if (tabCamera) tabCamera.onclick = () => { currentMode = "camera"; renderActiveTab(); };

    if (window.SyncHub && typeof window.SyncHub.discoverServer === "function") {
      window.SyncHub.discoverServer(true).then(base => {
        if (modalSeq !== App._connectModalSeq) return;
        if (base !== null && window.SyncHub._serverInfo) {
          if (App.sync && typeof App.sync.reconnect === "function") App.sync.reconnect();
          cachedBase = base;
          cachedData = window.SyncHub._serverInfo;
          renderActiveTab();
        } else {
          if (onlineContent) onlineContent.style.display = "none";
          if (offlineNotice) offlineNotice.style.display = "block";
        }
      }).catch(() => {
        if (modalSeq !== App._connectModalSeq) return;
        if (onlineContent) onlineContent.style.display = "none";
        if (offlineNotice) offlineNotice.style.display = "block";
      });
    }
  },

  startMatch: function(config, boardId = null) {
    const bid = boardId ? String(boardId) : (App.findFirstFreeBoard() || App.focusedBoardId || "1");
    App.startMatchOnBoard(bid, config, null, { stayOnDashboard: false });
  },

  initAppListeners: function() {
    App.views = {
      home: document.getElementById("view-home"),
      matchSetup: document.getElementById("view-match-setup"),
      scorer: document.getElementById("view-scorer"),
      tourneySetup: document.getElementById("view-tournament-setup"),
      tourneyDash: document.getElementById("view-tournament-dashboard"),
      inspector: document.getElementById("view-inspector")
    };

    App.navBtns = {
      home: document.getElementById("nav-home"),
      quickMatch: document.getElementById("nav-quick-match"),
      tournament: document.getElementById("nav-tournament"),
      inspector: document.getElementById("nav-inspector"),
      midStats: document.getElementById("nav-tourney-stats")
    };

    App.navBtns.home.addEventListener("click", () => App.showView("home"));
    App.navBtns.quickMatch.addEventListener("click", () => {
      const quickBoardId = App.getBoardIds().find(id => {
        const b = App.boards[id];
        return b && b.match && !b.match.isFinished && !b.isTournamentMatch;
      });
      if (quickBoardId) {
        App.focusBoard(quickBoardId, true);
      } else {
        App.showView("matchSetup");
      }
    });
    App.navBtns.tournament.addEventListener("click", () => {
      if (App.activeTournament) App.showView("tourneyDash");
      else App.showView("tourneySetup");
    });
    if (App.navBtns.inspector) {
      App.navBtns.inspector.addEventListener("click", () => App.showView("inspector"));
    }
    App.navBtns.midStats.addEventListener("click", App.openMidTournamentStats);

    const navConnectPhone = document.getElementById("nav-connect-phone");
    if (navConnectPhone) navConnectPhone.addEventListener("click", () => App.openConnectPhoneModal());

    const themeBtn = document.getElementById("btn-theme-toggle");
    if (themeBtn) themeBtn.addEventListener("click", App.toggleTheme);
    try {
      App.applyTheme(localStorage.getItem("darts_theme") === "light" ? "light" : "dark");
    } catch (e) {}

    const btnHomeConnect = document.getElementById("btn-home-connect-phone");
    if (btnHomeConnect) btnHomeConnect.addEventListener("click", () => App.openConnectPhoneModal());

    const btnHomeInspector = document.getElementById("btn-home-open-inspector");
    if (btnHomeInspector) btnHomeInspector.addEventListener("click", () => App.showView("inspector"));

    const btnCloseConnect = document.getElementById("btn-close-connect-phone");
    if (btnCloseConnect) {
      btnCloseConnect.addEventListener("click", () => {
        const m = document.getElementById("modal-connect-phone");
        if (m) m.style.display = "none";
      });
    }

    document.getElementById("btn-start-quick-match").addEventListener("click", () => App.showView("matchSetup"));
    document.getElementById("btn-home-match-history")?.addEventListener("click", () => {
      if (App.openSavedMatchesModal) App.openSavedMatchesModal();
    });
    document.getElementById("btn-start-tourney-setup").addEventListener("click", () => {
      if (App.activeTournament) App.showView("tourneyDash");
      else App.showView("tourneySetup");
    });
    document.getElementById("btn-cancel-match-setup").addEventListener("click", () => App.showView("home"));
    document.getElementById("btn-cancel-tourney-setup").addEventListener("click", () => App.showView("home"));

    document.getElementById("setup-game-type").addEventListener("change", (e) => {
      document.getElementById("setup-custom-score-group").style.display = e.target.value === "custom" ? "block" : "none";
    });

    const setupBullToggle = document.getElementById("setup-bull-off-toggle");
    const setupBullConfig = document.getElementById("setup-bull-off-config");
    if (setupBullToggle && setupBullConfig) {
      setupBullToggle.addEventListener("change", (e) => {
        setupBullConfig.style.display = e.target.checked ? "flex" : "none";
      });
    }

    const tourneyBullToggle = document.getElementById("tourney-bull-off-toggle");
    const tourneyBullConfig = document.getElementById("tourney-bull-off-config");
    if (tourneyBullToggle && tourneyBullConfig) {
      tourneyBullToggle.addEventListener("change", (e) => {
        tourneyBullConfig.style.display = e.target.checked ? "flex" : "none";
      });
    }

    const setupPlayersList = document.getElementById("setup-players-list");
    const setupPlayerCount = document.getElementById("setup-player-count");
    const btnAddSetupPlayer = document.getElementById("btn-setup-add-player");
    let setupPlayerNames = ["Player 1", "Player 2"];

    function renderSetupPlayers(focusIdx = -1) {
      if (!setupPlayersList) return;
      setupPlayersList.innerHTML = "";
      setupPlayerNames.forEach((name, idx) => {
        const row = document.createElement("div");
        row.className = "setup-player-row";
        const lbl = document.createElement("span");
        lbl.className = "setup-player-idx";
        lbl.textContent = `P${idx + 1}`;

        const input = document.createElement("input");
        input.type = "text";
        input.className = "form-control setup-player-name";
        if (idx === 0) input.id = "setup-p1-name";
        else if (idx === 1) input.id = "setup-p2-name";
        input.value = name;
        input.placeholder = `Player ${idx + 1}`;
        input.addEventListener("input", () => {
          setupPlayerNames[idx] = input.value;
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-secondary btn-sm setup-player-del";
        delBtn.textContent = "✕";
        delBtn.title = "Remove player";
        delBtn.disabled = setupPlayerNames.length <= 2;
        delBtn.addEventListener("click", () => {
          if (setupPlayerNames.length <= 2) return;
          setupPlayerNames.splice(idx, 1);
          renderSetupPlayers();
        });

        row.appendChild(lbl);
        row.appendChild(input);
        row.appendChild(delBtn);
        setupPlayersList.appendChild(row);
      });
      if (setupPlayerCount) setupPlayerCount.textContent = String(setupPlayerNames.length);
      if (focusIdx >= 0) {
        const inputs = setupPlayersList.querySelectorAll(".setup-player-name");
        if (inputs[focusIdx]) {
          inputs[focusIdx].focus();
          inputs[focusIdx].select();
        }
      }
    }

    if (btnAddSetupPlayer) {
      btnAddSetupPlayer.addEventListener("click", () => {
        setupPlayerNames.push(`Player ${setupPlayerNames.length + 1}`);
        renderSetupPlayers(setupPlayerNames.length - 1);
      });
    }
    renderSetupPlayers();

    document.getElementById("btn-launch-match").addEventListener("click", () => {
      const freeBoard = App.findFirstFreeBoard();
      let targetBoardId = freeBoard;
      if (!targetBoardId) {
        if (!confirm(`All ${App.boardCount} boards are currently in use. Replace the active match on Board ${App.focusedBoardId}?`)) {
          return;
        }
        targetBoardId = App.focusedBoardId || "1";
      }

      const inputs = setupPlayersList ? Array.from(setupPlayersList.querySelectorAll(".setup-player-name")) : [];
      const players = inputs.length >= 2
        ? inputs.map((el, i) => el.value.trim() || `Player ${i + 1}`)
        : ["Player 1", "Player 2"];
      const typeVal = document.getElementById("setup-game-type").value;
      let startingScore = parseInt(typeVal, 10);
      if (typeVal === "custom") startingScore = parseInt(document.getElementById("setup-custom-score").value, 10) || 501;
      const legsToWin = parseInt(document.getElementById("setup-legs-to-win").value, 10) || 3;
      const doubleOut = document.getElementById("setup-out-mode").value === "double";
      const trackDoubles = document.getElementById("setup-track-doubles").checked;
      const bullOff = setupBullToggle && setupBullToggle.checked;
      const bullOffAfterRounds = bullOff ? (parseInt(document.getElementById("setup-bull-off-rounds").value, 10) || 15) : 0;

      App.promptMatchStarter({
        players,
        player1: players[0],
        player2: players[1],
        startingScore,
        legsToWin,
        doubleOut,
        trackDoubles,
        bullOffAfterRounds
      }, {
        boardId: targetBoardId,
        tournamentMatch: null,
        allowStayOnDashboard: false
      });
    });
  },

  init: function() {
    App.ensureBoards(1, { silent: true });
    const screen = new URLSearchParams(location.search).get("screen") || location.hash.slice(1);
    if (screen === "display") {
      App.initSpectator();
    } else if (screen === "remote") {
      App.initRemote();
    } else if (screen === "camera") {
      App.initCamera();
    } else if (screen === "inspector") {
      App.initInspector(true);
    } else if (screen === "overview") {
      App.initOverview();
    } else {
      App.sync = new SyncHub(true);
      App.initAppListeners();
      App.initScorerUI();
      App.initKeypad();
      App.initTournamentUI();
      App.initModals();
      if (App.initInspector) App.initInspector(false);
      App.renderPlayerTags();
      App.loadTournamentFromStorage();
      App.loadActiveBoardsFromStorage();

      App.sync.onHostConflict(() => {
        const banner = document.getElementById("host-conflict-banner");
        if (banner) banner.style.display = "flex";
      });
      const dismissConflict = document.getElementById("btn-dismiss-host-conflict");
      if (dismissConflict) {
        dismissConflict.addEventListener("click", () => {
          const banner = document.getElementById("host-conflict-banner");
          if (banner) banner.style.display = "none";
        });
      }

      App.sync.onOpen(() => {
        App.broadcastBoardConfig();
        App.broadcastAllBoards();
        App.broadcastTournamentState();
      });

      App.sync.onRequest((reqBoardId) => {
        App.broadcastBoardConfig();
        if (reqBoardId) {
          App.broadcastBoardState(reqBoardId);
        } else {
          App.broadcastAllBoards();
          App.broadcastTournamentState();
        }
      });

      App.broadcastBoardConfig();
      App.broadcastAllBoards();
      App.broadcastTournamentState();
      App.showView("home");
    }
  }
};

// Read/write proxies backed by App.boards[App.focusedBoardId] so no dual-state drift occurs
Object.defineProperty(window.App, "activeMatch", {
  configurable: true,
  enumerable: true,
  get: function() {
    const b = App.boards[App.focusedBoardId];
    return b ? b.match : null;
  },
  set: function(val) {
    const b = App.getBoard(App.focusedBoardId);
    b.match = val;
  }
});

Object.defineProperty(window.App, "currentTournamentMatch", {
  configurable: true,
  enumerable: true,
  get: function() {
    const b = App.boards[App.focusedBoardId];
    return b ? b.tournamentMatch : null;
  },
  set: function(val) {
    const b = App.getBoard(App.focusedBoardId);
    b.tournamentMatch = val;
    b.tournamentMatchId = val ? val.id : null;
    b.isTournamentMatch = Boolean(val);
    b.stageName = val ? (val.stageName || val.groupId || null) : null;
  }
});
