// Mobile remote scorer controller (?screen=remote)
window.App = window.App || {};

App.initRemote = function() {
  const mainApp = document.getElementById("main-app-container");
  const spectatorScreen = document.getElementById("spectator-screen");
  const remoteScreen = document.getElementById("remote-screen");

  if (mainApp) mainApp.style.display = "none";
  if (spectatorScreen) spectatorScreen.style.display = "none";
  if (remoteScreen) remoteScreen.style.display = "flex";

  const initialBoardId = App.getUrlBoardId ? App.getUrlBoardId() : null;
  const sync = new SyncHub(false, { mode: "board", boardId: initialBoardId });
  App.sync = sync;

  let currentState = null;
  let bullOffKey = "";
  let remoteNumVal = "";
  let remoteSelectedDoubleAttempts = 0;
  let remoteDartsCount = 3;

  // Cache DOM elements
  const elWaiting = document.getElementById("remote-waiting");
  const elContent = document.getElementById("remote-active-content");

  const elHeader2p = document.getElementById("remote-score-header-2p");
  const elHeaderMulti = document.getElementById("remote-score-header-multi");
  const elP1Box = document.getElementById("rem-p1-box");
  const elP2Box = document.getElementById("rem-p2-box");
  const elP1Name = document.getElementById("rem-p1-name");
  const elP2Name = document.getElementById("rem-p2-name");
  const elP1Score = document.getElementById("rem-p1-score");
  const elP2Score = document.getElementById("rem-p2-score");
  const elP1Legs = document.getElementById("rem-p1-legs");
  const elP2Legs = document.getElementById("rem-p2-legs");
  const elP1Checkout = document.getElementById("rem-p1-checkout");
  const elP2Checkout = document.getElementById("rem-p2-checkout");
  const elTurnBadge = document.getElementById("rem-turn-indicator");

  const elScoreDisplay = document.getElementById("rem-score-display");
  const elDoublePrompt = document.getElementById("rem-double-prompt");
  const elDartsCountSel = document.getElementById("rem-darts-count");

  const elFinishCard = document.getElementById("rem-finish-overlay");
  const elFinishWinner = document.getElementById("rem-finish-winner");
  const elFinishSummary = document.getElementById("rem-finish-summary");
  const elBtnFinishOk = document.getElementById("rem-btn-finish-ok");

  const elBullOffCard = document.getElementById("rem-bulloff-overlay");
  const elBoPlayersGrid = document.getElementById("rem-bo-players-grid");
  const elBoActionsRow = document.getElementById("rem-bo-actions-row");
  const elBoStatus = document.getElementById("rem-bo-status");
  let boThrows = [];

  function updateNumpadDisplay() {
    if (elScoreDisplay) {
      elScoreDisplay.textContent = remoteNumVal || "0";
      if (!remoteNumVal) {
        elScoreDisplay.classList.add("placeholder");
      } else {
        elScoreDisplay.classList.remove("placeholder");
      }
    }
  }

  const keypadCtrl = App.createKeypadController({
    prefix: "rem-",
    totalId: "rem-keypad-total",
    clearBtnId: "rem-btn-clear-keypad",
    submitBtnId: "rem-btn-submit-keypad",
    bull25Class: "rem-target-btn rem-bull-25",
    bull50Class: "rem-target-btn rem-bull-50",
    getScoreState: () => {
      if (!currentState || !currentState.scores) return null;
      return {
        activeScore: currentState.scores[currentState.currentTurn],
        doubleOut: currentState.doubleOut !== false
      };
    },
    onCameraEarlyEnd: (payload) => {
      if (sync && currentState) {
        sync.sendCamera({ visitKey: currentState.activeVisitKey, ...payload }, boardClient.getBoardId());
      }
    },
    onSubmit: ({ total, dartsCount, doubleAttempts, dartBreakdown }) => {
      if (!currentState || currentState.isFinished) return false;
      if (currentState.isBullOffDue) return false;
      sync.sendAction({
        type: "VISIT",
        matchId: currentState.id,
        historyLength: currentState.historyLength,
        score: total,
        dartsCount,
        doubleAttempts,
        dartBreakdown
      }, boardClient.getBoardId());
      return true;
    }
  });

  function evaluateBullOffState() {
    if (!elBoStatus || !currentState) return;
    const players = App.getMatchPlayers(currentState);
    if (boThrows.length !== players.length || boThrows.some(v => v === null)) {
      elBoStatus.textContent = "Throw for all players to determine result:";
      return;
    }
    const maxVal = Math.max(...boThrows);
    const winners = [];
    boThrows.forEach((v, i) => { if (v === maxVal) winners.push(i); });
    if (winners.length === 1) {
      elBoStatus.textContent = `🏆 ${players[winners[0]]} won the Bull-off!`;
    } else {
      elBoStatus.textContent = `⚖️ Tie (${maxVal} pts: ${winners.map(i => players[i]).join(", ")})! Re-throw.`;
    }
  }

  function renderRemoteBullOff(state) {
    if (!elBoPlayersGrid || !elBoActionsRow) return;
    const players = App.getMatchPlayers(state);
    boThrows = Array.isArray(state.bullOffThrows) && state.bullOffThrows.length === players.length
      ? [...state.bullOffThrows]
      : new Array(players.length).fill(null);

    elBoPlayersGrid.innerHTML = "";
    players.forEach((name, idx) => {
      const curVal = boThrows[idx];
      const col = document.createElement("div");
      col.className = "rem-bo-player-col";
      col.innerHTML = `
        <div style="font-weight: 700; margin-bottom: 0.4rem;">${App.escapeHtml(name)}</div>
        <div style="display: flex; flex-direction: column; gap: 0.35rem;">
          <button type="button" class="btn btn-secondary btn-sm rem-bo-throw-btn ${curVal === 0 ? "selected" : ""}" data-pidx="${idx}" data-val="0">Miss (0)</button>
          <button type="button" class="btn btn-secondary btn-sm rem-bo-throw-btn ${curVal === 25 ? "selected" : ""}" data-pidx="${idx}" data-val="25">Outer (25)</button>
          <button type="button" class="btn btn-secondary btn-sm rem-bo-throw-btn ${curVal === 50 ? "selected" : ""}" data-pidx="${idx}" data-val="50">Bull (50)</button>
        </div>
        <div style="margin-top: 0.35rem; font-size: 0.82rem;">Throw: <strong id="rem-bo-val-${idx}">${curVal !== null && curVal !== undefined ? curVal : "-"}</strong></div>
      `;
      col.querySelectorAll(".rem-bo-throw-btn").forEach(btn => {
        btn.addEventListener("click", () => {
          col.querySelectorAll(".rem-bo-throw-btn").forEach(b => b.classList.remove("selected"));
          btn.classList.add("selected");
          const val = parseInt(btn.dataset.val, 10);
          boThrows[idx] = val;
          const valEl = document.getElementById(`rem-bo-val-${idx}`);
          if (valEl) valEl.textContent = String(val);
          evaluateBullOffState();
          sync.sendAction({
            type: "BULL_OFF_THROW",
            matchId: state.id,
            legIndex: state.currentLegIndex,
            playerIndex: idx,
            val
          }, boardClient.getBoardId());
        });
      });
      elBoPlayersGrid.appendChild(col);
    });
    evaluateBullOffState();

    elBoActionsRow.innerHTML = "";
    players.forEach((name, idx) => {
      const legBtn = document.createElement("button");
      legBtn.type = "button";
      legBtn.className = "btn btn-primary";
      legBtn.textContent = `Award Leg: ${name}`;
      legBtn.addEventListener("click", () => sync.sendAction({
        type: "BULL_OFF_RESOLVE",
        matchId: state.id,
        legIndex: state.currentLegIndex,
        winnerIndex: idx,
        decideEntireMatch: false
      }, boardClient.getBoardId()));
      elBoActionsRow.appendChild(legBtn);

      const matchBtn = document.createElement("button");
      matchBtn.type = "button";
      matchBtn.className = "btn btn-gold btn-sm";
      matchBtn.textContent = `🏆 Award Match: ${name}`;
      matchBtn.addEventListener("click", () => sync.sendAction({
        type: "BULL_OFF_RESOLVE",
        matchId: state.id,
        legIndex: state.currentLegIndex,
        winnerIndex: idx,
        decideEntireMatch: true
      }, boardClient.getBoardId()));
      elBoActionsRow.appendChild(matchBtn);
    });
  }

  function resetRemoteInputs() {
    remoteNumVal = "";
    remoteSelectedDoubleAttempts = 0;
    remoteDartsCount = 3;
    if (elDartsCountSel) elDartsCountSel.value = "3";
    document.querySelectorAll(".rem-dbl-btn").forEach((b, idx) => {
      if (idx === 0) b.classList.add("selected");
      else b.classList.remove("selected");
    });
    updateNumpadDisplay();
    if (keypadCtrl && keypadCtrl.reset) keypadCtrl.reset();
  }

  function renderRemoteState(state) {
    const prevKey = currentState ? `${currentState.id}:${currentState.activeVisitKey}` : "";
    const nextKey = state ? `${state.id}:${state.activeVisitKey}` : "";
    if (prevKey && nextKey !== prevKey) {
      const dblOv = document.getElementById("rem-double-confirm-overlay");
      if (dblOv) dblOv.style.display = "none";
      resetRemoteInputs();
    }
    currentState = state;
    if (!state || !state.id || state.active === false) {
      App.currentVisitKey = "";
      bullOffKey = "";
      resetRemoteInputs();
      const curBid = boardClient ? boardClient.getBoardId() : (App.focusedBoardId || "1");
      if (App.updateCameraBadge) App.updateCameraBadge({ boardId: curBid, capturedDarts: 0, thumbs: [null, null, null] });
      if (elWaiting) elWaiting.style.display = "flex";
      if (elContent) elContent.style.display = "none";
      return;
    }
    App.currentVisitKey = state.activeVisitKey || `${state.id}_L${state.currentLegIndex || 1}_V${state.currentVisitNumber || 1}`;

    if (elWaiting) elWaiting.style.display = "none";
    if (elContent) elContent.style.display = "flex";

    const players = App.getMatchPlayers(state);
    const legs = App.getMatchLegs(state);
    const checkouts = Array.isArray(state.checkouts) ? state.checkouts : [state.p1Checkout, state.p2Checkout];

    // Player Header
    if (players.length === 2) {
      if (elHeader2p) elHeader2p.style.display = "grid";
      if (elHeaderMulti) elHeaderMulti.style.display = "none";

      if (elP1Name) elP1Name.textContent = players[0];
      if (elP2Name) elP2Name.textContent = players[1];
      if (elP1Score) elP1Score.textContent = state.scores[0];
      if (elP2Score) elP2Score.textContent = state.scores[1];
      if (elP1Legs) elP1Legs.textContent = `${legs[0]} / ${state.legsToWin}`;
      if (elP2Legs) elP2Legs.textContent = `${legs[1]} / ${state.legsToWin}`;

      if (elP1Checkout) elP1Checkout.textContent = checkouts[0] ? `🎯 ${checkouts[0]}` : "";
      if (elP2Checkout) elP2Checkout.textContent = checkouts[1] ? `🎯 ${checkouts[1]}` : "";

      const isP1Turn = state.currentTurn === 0;
      if (elP1Box && elP2Box) {
        if (isP1Turn) {
          elP1Box.classList.add("active-turn");
          elP2Box.classList.remove("active-turn");
        } else {
          elP2Box.classList.add("active-turn");
          elP1Box.classList.remove("active-turn");
        }
      }
    } else if (elHeaderMulti) {
      if (elHeader2p) elHeader2p.style.display = "none";
      elHeaderMulti.style.display = "grid";
      elHeaderMulti.innerHTML = "";
      const frag = document.createDocumentFragment();
      players.forEach((name, idx) => {
        const box = document.createElement("div");
        box.className = "rem-player-box rem-multi-box" + (state.currentTurn === idx ? " active-turn" : "");
        box.title = "Tap to set as starter before throwing";
        box.innerHTML = `
          <div class="rem-player-name">${App.escapeHtml(name)}</div>
          <div class="rem-score">${state.scores[idx]}</div>
          <div class="rem-legs-badge">${legs[idx] ?? 0} / ${state.legsToWin}</div>
          <div class="rem-checkout">${checkouts[idx] ? `🎯 ${App.escapeHtml(checkouts[idx])}` : ""}</div>
        `;
        box.addEventListener("click", () => {
          sync.sendAction({
            type: "SET_STARTER",
            matchId: state.id,
            historyLength: state.historyLength,
            playerIndex: idx
          }, boardClient.getBoardId());
        });
        frag.appendChild(box);
      });
      elHeaderMulti.appendChild(frag);
    }

    const curPlayerName = players[state.currentTurn] || players[0];
    if (elTurnBadge) elTurnBadge.textContent = `${curPlayerName}'s Turn`;

    // Double attempts and 1/2/3 darts selector bar visibility
    const activeScore = state.scores[state.currentTurn];
    const canFinish = isFinishPossible(activeScore, state.doubleOut);
    if (elDoublePrompt) {
      if (activeScore <= 180) {
        elDoublePrompt.style.display = "flex";
        const showDblBtns = Boolean(canFinish && state.doubleOut && state.trackDoubles);
        const lbl = elDoublePrompt.querySelector(".rem-dbl-label");
        const btns = elDoublePrompt.querySelector(".rem-dbl-buttons");
        if (lbl) lbl.style.display = showDblBtns ? "" : "none";
        if (btns) btns.style.display = showDblBtns ? "flex" : "none";
      } else {
        elDoublePrompt.style.display = "none";
      }
    }

    // Bull-off overlay (keyed by boardId + matchId + legIndex)
    if (elBullOffCard) {
      if (state.isBullOffDue) {
        const nextBoKey = `${state.boardId || boardClient.getBoardId()}:${state.id}:${state.currentLegIndex}`;
        if (nextBoKey !== bullOffKey || Array.isArray(state.bullOffThrows)) {
          bullOffKey = nextBoKey;
          renderRemoteBullOff(state);
        }
        elBullOffCard.style.display = "flex";
      } else {
        bullOffKey = "";
        elBullOffCard.style.display = "none";
      }
    }

    // Finish overlay
    if (elFinishCard) {
      if (state.isFinished) {
        elFinishCard.style.display = "flex";
        if (elFinishWinner) elFinishWinner.textContent = `🎉 Winner: ${state.winner}`;
        if (elFinishSummary) elFinishSummary.textContent = App.formatMatchScoreSummary(state);
      } else {
        elFinishCard.style.display = "none";
      }
    }
  }

  // --- Remote actions dispatcher ---
  function submitScore(score, isBust = false) {
    if (!currentState || currentState.isFinished) return;
    if (currentState.isBullOffDue) return;
    const enteredVal = parseInt(score, 10) || 0;
    const num = isBust ? enteredVal : parseInt(score, 10);
    if (!isBust && (isNaN(num) || num < 0 || num > 180)) {
      alert("Score must be between 0 and 180");
      return;
    }
    if (!isBust && !isValidThreeDartScore(num)) {
      alert(`Invalid score: ${num} cannot be scored with 3 darts.`);
      return;
    }

    const activeScore = currentState.scores[currentState.currentTurn];
    const canFinish = isFinishPossible(activeScore, currentState.doubleOut);
    const remaining = activeScore - num;
    if (!isBust && (remaining < 0 || (currentState.doubleOut && remaining === 1) || (remaining === 0 && !canFinish))) {
      isBust = true;
    }

    let dCount = remoteDartsCount;
    const isCheckout = !isBust && remaining === 0 && canFinish;
    if ((isBust || isCheckout) && dCount === 3 && App.lastCameraCapturedDarts >= 1 && App.lastCameraCapturedDarts <= 2) {
      dCount = App.lastCameraCapturedDarts;
    }

    const dispatchVisit = (finalBust, finalDblAttempts) => {
      const dartsUsed = (!finalBust && isCheckout && dCount < finalDblAttempts) ? finalDblAttempts : dCount;
      sync.sendAction({
        type: "VISIT",
        matchId: currentState.id,
        historyLength: currentState.historyLength,
        score: finalBust ? 0 : num,
        enteredScore: num,
        dartsCount: dartsUsed,
        doubleAttempts: finalDblAttempts,
        bust: finalBust
      }, boardClient.getBoardId());

      remoteNumVal = "";
      remoteSelectedDoubleAttempts = 0;
      remoteDartsCount = 3;
      if (elDartsCountSel) elDartsCountSel.value = "3";
      document.querySelectorAll(".rem-dbl-btn").forEach((b, idx) => {
        if (idx === 0) b.classList.add("selected");
        else b.classList.remove("selected");
      });
      updateNumpadDisplay();
    };

    const dblOverlay = document.getElementById("rem-double-confirm-overlay");
    if (isCheckout && currentState.doubleOut && dblOverlay) {
      const players = App.getMatchPlayers(currentState);
      const pName = players[currentState.currentTurn] || players[0];
      const titleEl = document.getElementById("rem-dbl-confirm-title");
      const subEl = document.getElementById("rem-dbl-confirm-sub");
      const trackBtns = document.getElementById("rem-dbl-confirm-track-btns");
      const yesBtn = document.getElementById("rem-btn-dbl-confirm-yes");
      const bustBtn = document.getElementById("rem-btn-dbl-confirm-bust");
      const cancelBtn = document.getElementById("rem-btn-dbl-confirm-cancel");
      const trackDbl = currentState.trackDoubles !== false;

      if (titleEl) titleEl.textContent = `🎯 ${pName} reached 0 from ${activeScore}`;
      if (subEl) subEl.textContent = trackDbl ? "Finished on a Double? Pick darts at double or mark Bust:" : "Did they finish on a Double?";
      if (trackBtns) trackBtns.style.display = trackDbl ? "flex" : "none";
      if (yesBtn) yesBtn.style.display = trackDbl ? "none" : "block";

      const closeOverlay = () => { dblOverlay.style.display = "none"; };
      dblOverlay.querySelectorAll(".rem-dbl-confirm-btn").forEach(b => {
        b.onclick = () => {
          closeOverlay();
          dispatchVisit(false, parseInt(b.dataset.dbl, 10) || 1);
        };
      });
      if (yesBtn) yesBtn.onclick = () => { closeOverlay(); dispatchVisit(false, 1); };
      if (bustBtn) bustBtn.onclick = () => { closeOverlay(); dispatchVisit(true, 0); };
      if (cancelBtn) cancelBtn.onclick = closeOverlay;

      dblOverlay.style.display = "flex";
      return;
    }

    dispatchVisit(isBust, remoteSelectedDoubleAttempts);
  }

  function initListeners() {
    // Top player boxes: click to set starter if at start of match
    if (elP1Box) {
      elP1Box.addEventListener("click", () => {
        if (!currentState) return;
        sync.sendAction({ type: "SET_STARTER", matchId: currentState.id, historyLength: currentState.historyLength, playerIndex: 0 }, boardClient.getBoardId());
      });
    }
    if (elP2Box) {
      elP2Box.addEventListener("click", () => {
        if (!currentState) return;
        sync.sendAction({ type: "SET_STARTER", matchId: currentState.id, historyLength: currentState.historyLength, playerIndex: 1 }, boardClient.getBoardId());
      });
    }

    // Tab switching (Numpad vs 3-Dart Keypad)
    const tabNum = document.getElementById("rem-tab-numpad");
    const tabKey = document.getElementById("rem-tab-keypad");
    const viewNum = document.getElementById("rem-view-numpad");
    const viewKey = document.getElementById("rem-view-keypad");

    if (tabNum && tabKey && viewNum && viewKey) {
      tabNum.addEventListener("click", () => {
        tabNum.classList.add("active");
        tabKey.classList.remove("active");
        viewNum.style.display = "flex";
        viewKey.style.display = "none";
      });
      tabKey.addEventListener("click", () => {
        tabKey.classList.add("active");
        tabNum.classList.remove("active");
        viewNum.style.display = "none";
        viewKey.style.display = "flex";
        keypadCtrl.updateSlots();
      });
    }

    // Calculator Numpad buttons (0-9)
    document.querySelectorAll(".rem-num-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const d = btn.dataset.digit;
        if (!d) return;
        if (remoteNumVal.length >= 3) return;
        const candidate = remoteNumVal + d;
        if (parseInt(candidate, 10) <= 180) {
          remoteNumVal = candidate;
          updateNumpadDisplay();
        }
      });
    });

    // Clear and Backspace
    const btnClear = document.getElementById("rem-btn-clear");
    if (btnClear) {
      btnClear.addEventListener("click", () => {
        remoteNumVal = "";
        updateNumpadDisplay();
      });
    }
    const btnBksp = document.getElementById("rem-btn-backspace");
    if (btnBksp) {
      btnBksp.addEventListener("click", () => {
        remoteNumVal = remoteNumVal.slice(0, -1);
        updateNumpadDisplay();
      });
    }

    // Common quick-score buttons
    document.querySelectorAll(".rem-common-btn[data-score]").forEach(btn => {
      btn.addEventListener("click", () => {
        const sc = btn.dataset.score;
        submitScore(sc, false);
      });
    });

    // Submit & Bust
    const btnSubmit = document.getElementById("rem-btn-submit");
    if (btnSubmit) {
      btnSubmit.addEventListener("click", () => submitScore(remoteNumVal || "0", false));
    }
    const btnBust = document.getElementById("rem-btn-bust");
    if (btnBust) {
      btnBust.addEventListener("click", () => submitScore(0, true));
    }

    // Undo Last Visit
    const btnUndo = document.getElementById("rem-btn-undo");
    if (btnUndo) {
      btnUndo.addEventListener("click", () => {
        if (!currentState) return;
        sync.sendAction({ type: "UNDO", matchId: currentState.id, historyLength: currentState.historyLength }, boardClient.getBoardId());
      });
    }

    // Darts at Double buttons
    document.querySelectorAll(".rem-dbl-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".rem-dbl-btn").forEach(b => b.classList.remove("selected"));
        btn.classList.add("selected");
        remoteSelectedDoubleAttempts = parseInt(btn.dataset.count, 10) || 0;
      });
    });

    // Darts count in visit select
    if (elDartsCountSel) {
      elDartsCountSel.addEventListener("change", (e) => {
        remoteDartsCount = parseInt(e.target.value, 10) || 3;
      });
    }

    // --- 3-Dart Keypad Mode Listeners ---
    keypadCtrl.init();

    // --- Finish Confirmation & Undo-after-win ---
    if (elBtnFinishOk) {
      elBtnFinishOk.addEventListener("click", () => {
        if (!currentState) return;
        sync.sendAction({ type: "FINISH_OK", matchId: currentState.id }, boardClient.getBoardId());
      });
    }
    const elBtnFinishUndo = document.getElementById("rem-btn-finish-undo");
    if (elBtnFinishUndo) {
      elBtnFinishUndo.addEventListener("click", () => {
        if (!currentState) return;
        sync.sendAction({ type: "UNDO", matchId: currentState.id, historyLength: currentState.historyLength }, boardClient.getBoardId());
      });
    }
  }

  const boardClient = App.initBoardClient(sync, {
    screen: "remote",
    badgeEls: [
      document.getElementById("rem-waiting-board-btn"),
      document.getElementById("rem-board-btn")
    ],
    onBoardChange: (bid) => {
      App.focusedBoardId = bid;
      currentState = null;
      bullOffKey = "";
      resetRemoteInputs();
      if (elWaiting) elWaiting.style.display = "flex";
      if (elContent) elContent.style.display = "none";
      ["rem-double-confirm-overlay", "rem-bulloff-overlay", "rem-finish-overlay"].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = "none";
      });
      if (App.updateCameraBadge) App.updateCameraBadge({ boardId: bid, capturedDarts: 0, thumbs: [null, null, null] });
    }
  });

  initListeners();
  sync.onState(renderRemoteState);
  sync.onCamera((payload) => {
    if (App.updateCameraBadge) App.updateCameraBadge(payload);
  });
};
