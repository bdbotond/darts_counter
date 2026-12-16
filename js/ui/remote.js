// Mobile remote scorer controller (?screen=remote)
window.App = window.App || {};

App.initRemote = function() {
  const mainApp = document.getElementById("main-app-container");
  const spectatorScreen = document.getElementById("spectator-screen");
  const remoteScreen = document.getElementById("remote-screen");

  if (mainApp) mainApp.style.display = "none";
  if (spectatorScreen) spectatorScreen.style.display = "none";
  if (remoteScreen) remoteScreen.style.display = "flex";

  const sync = new SyncHub(false);
  App.sync = sync;

  let currentState = null;
  let wasBullOffDue = false;
  let remoteNumVal = "";
  let remoteSelectedDoubleAttempts = 0;
  let remoteDartsCount = 3;

  // Cache DOM elements
  const elWaiting = document.getElementById("remote-waiting");
  const elContent = document.getElementById("remote-active-content");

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
  const elBoP1Val = document.getElementById("rem-bo-p1-val");
  const elBoP2Val = document.getElementById("rem-bo-p2-val");
  const elBoStatus = document.getElementById("rem-bo-status");
  let boThrows = { p1: null, p2: null };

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
        sync.sendCamera({ visitKey: currentState.activeVisitKey, ...payload });
      }
    },
    onSubmit: ({ total, dartsCount, doubleAttempts, dartBreakdown }) => {
      if (!currentState || currentState.isFinished) return false;
      if (currentState.isBullOffDue) return false;
      sync.sendAction({
        type: "VISIT",
        score: total,
        dartsCount,
        doubleAttempts,
        dartBreakdown
      });
      return true;
    }
  });

  function evaluateBullOffState() {
    if (!elBoStatus) return;
    if (boThrows.p1 === null || boThrows.p2 === null) {
      elBoStatus.textContent = "Throw for both players to determine result:";
      return;
    }
    if (boThrows.p1 > boThrows.p2) {
      elBoStatus.textContent = `🏆 ${currentState.player1} won the Bull-off!`;
    } else if (boThrows.p2 > boThrows.p1) {
      elBoStatus.textContent = `🏆 ${currentState.player2} won the Bull-off!`;
    } else {
      elBoStatus.textContent = `⚖️ Tie (${boThrows.p1} pts each)! Re-throw.`;
    }
  }

  function renderRemoteState(state) {
    currentState = state;
    if (!state || !state.id || state.active === false) {
      App.currentVisitKey = "";
      if (elWaiting) elWaiting.style.display = "flex";
      if (elContent) elContent.style.display = "none";
      return;
    }
    App.currentVisitKey = state.activeVisitKey || `${state.id}_L${state.currentLegIndex || 1}_V${state.currentVisitNumber || 1}`;

    if (elWaiting) elWaiting.style.display = "none";
    if (elContent) elContent.style.display = "flex";

    // Player Header
    if (elP1Name) elP1Name.textContent = state.player1;
    if (elP2Name) elP2Name.textContent = state.player2;
    if (elP1Score) elP1Score.textContent = state.scores[0];
    if (elP2Score) elP2Score.textContent = state.scores[1];
    if (elP1Legs) elP1Legs.textContent = `${state.legsP1} / ${state.legsToWin}`;
    if (elP2Legs) elP2Legs.textContent = `${state.legsP2} / ${state.legsToWin}`;

    if (elP1Checkout) elP1Checkout.textContent = state.p1Checkout ? `🎯 ${state.p1Checkout}` : "";
    if (elP2Checkout) elP2Checkout.textContent = state.p2Checkout ? `🎯 ${state.p2Checkout}` : "";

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

    const curPlayerName = isP1Turn ? state.player1 : state.player2;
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

    // Bull-off overlay
    if (elBullOffCard) {
      if (state.isBullOffDue) {
        if (!wasBullOffDue) {
          boThrows = { p1: null, p2: null };
          if (elBoP1Val) elBoP1Val.textContent = "-";
          if (elBoP2Val) elBoP2Val.textContent = "-";
          if (elBoStatus) elBoStatus.textContent = "Record each player's throw at the Bull:";
          document.querySelectorAll(".rem-bo-p1-btn, .rem-bo-p2-btn").forEach(b => b.classList.remove("selected"));
        }
        elBullOffCard.style.display = "flex";
        document.getElementById("rem-bo-p1-name").textContent = state.player1;
        document.getElementById("rem-bo-p2-name").textContent = state.player2;
        document.getElementById("rem-btn-bo-leg-p1").textContent = `Award Leg: ${state.player1}`;
        document.getElementById("rem-btn-bo-leg-p2").textContent = `Award Leg: ${state.player2}`;
        const btnBoMatchP1 = document.getElementById("rem-btn-bo-match-p1");
        const btnBoMatchP2 = document.getElementById("rem-btn-bo-match-p2");
        if (btnBoMatchP1) btnBoMatchP1.textContent = `🏆 Award Match: ${state.player1}`;
        if (btnBoMatchP2) btnBoMatchP2.textContent = `🏆 Award Match: ${state.player2}`;
      } else {
        elBullOffCard.style.display = "none";
      }
    }
    wasBullOffDue = Boolean(state.isBullOffDue);

    // Finish overlay
    if (elFinishCard) {
      if (state.isFinished) {
        elFinishCard.style.display = "flex";
        if (elFinishWinner) elFinishWinner.textContent = `🎉 Winner: ${state.winner}`;
        if (elFinishSummary) elFinishSummary.textContent = `${state.player1} ${state.legsP1} - ${state.legsP2} ${state.player2}`;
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
        score: finalBust ? 0 : num,
        enteredScore: num,
        dartsCount: dartsUsed,
        doubleAttempts: finalDblAttempts,
        bust: finalBust
      });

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
      const pName = currentState.currentTurn === 0 ? currentState.player1 : currentState.player2;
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
        sync.sendAction({ type: "SET_STARTER", playerIndex: 0 });
      });
    }
    if (elP2Box) {
      elP2Box.addEventListener("click", () => {
        sync.sendAction({ type: "SET_STARTER", playerIndex: 1 });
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
        sync.sendAction({ type: "UNDO" });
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

    // --- Bull-off Modal Handlers ---
    ["p1", "p2"].forEach(player => {
      const valEl = player === "p1" ? elBoP1Val : elBoP2Val;
      document.querySelectorAll(`.rem-bo-${player}-btn`).forEach(btn => {
        btn.addEventListener("click", () => {
          document.querySelectorAll(`.rem-bo-${player}-btn`).forEach(b => b.classList.remove("selected"));
          btn.classList.add("selected");
          boThrows[player] = parseInt(btn.dataset.val, 10);
          if (valEl) valEl.textContent = btn.dataset.val;
          evaluateBullOffState();
          sync.sendAction({ type: "BULL_OFF_THROW", player, val: boThrows[player] });
        });
      });
    });

    const btnBoLegP1 = document.getElementById("rem-btn-bo-leg-p1");
    const btnBoLegP2 = document.getElementById("rem-btn-bo-leg-p2");
    const btnBoMatchP1 = document.getElementById("rem-btn-bo-match-p1");
    const btnBoMatchP2 = document.getElementById("rem-btn-bo-match-p2");

    if (btnBoLegP1) btnBoLegP1.addEventListener("click", () => sync.sendAction({ type: "BULL_OFF_RESOLVE", winnerIndex: 0, decideEntireMatch: false }));
    if (btnBoLegP2) btnBoLegP2.addEventListener("click", () => sync.sendAction({ type: "BULL_OFF_RESOLVE", winnerIndex: 1, decideEntireMatch: false }));
    if (btnBoMatchP1) btnBoMatchP1.addEventListener("click", () => sync.sendAction({ type: "BULL_OFF_RESOLVE", winnerIndex: 0, decideEntireMatch: true }));
    if (btnBoMatchP2) btnBoMatchP2.addEventListener("click", () => sync.sendAction({ type: "BULL_OFF_RESOLVE", winnerIndex: 1, decideEntireMatch: true }));

    // --- Finish Confirmation ---
    if (elBtnFinishOk) {
      elBtnFinishOk.addEventListener("click", () => {
        sync.sendAction({ type: "FINISH_OK" });
      });
    }
  }

  initListeners();
  sync.onState(renderRemoteState);
  sync.onCamera((payload) => {
    if (App.updateCameraBadge) App.updateCameraBadge(payload);
  });
  sync.request();
};
