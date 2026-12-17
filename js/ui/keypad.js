// Keypad and score input controller
window.App = window.App || {};

App.resetKeypad = function() {};

App.createKeypadController = function(opts) {
  const prefix = opts.prefix || "";
  const targetsId = opts.targetsId || `${prefix}keypad-targets`;
  const totalId = opts.totalId || `${prefix}keypad-visit-total`;
  const clearBtnId = opts.clearBtnId || `${prefix}btn-clear-keypad-darts`;
  const submitBtnId = opts.submitBtnId || `${prefix}btn-submit-keypad-visit`;
  const targetClass = opts.targetClass || `${prefix}target-btn`;
  const bull25Class = opts.bull25Class || `${prefix}target-btn bull`;
  const bull50Class = opts.bull50Class || `${prefix}target-btn d-bull`;

  let darts = [];
  let multiplier = 1;

  function setMultiplier(mult) {
    multiplier = mult;
    const s = document.getElementById(`${prefix}mult-single`);
    const d = document.getElementById(`${prefix}mult-double`);
    const t = document.getElementById(`${prefix}mult-triple`);
    [s, d, t].forEach(b => b && b.classList.remove("active"));
    if (mult === 1 && s) s.classList.add("active");
    else if (mult === 2 && d) d.classList.add("active");
    else if (mult === 3 && t) t.classList.add("active");
  }

  function getPreviewState() {
    const state = opts.getScoreState ? opts.getScoreState() : null;
    if (!state) return { ended: false, bust: false, won: false };
    let running = state.activeScore;
    for (let i = 0; i < darts.length; i++) {
      const d = darts[i];
      const next = running - d.score;
      if (state.doubleOut) {
        if (next < 0 || next === 1 || (next === 0 && !d.isDouble)) return { ended: true, bust: true, won: false };
        if (next === 0 && d.isDouble) return { ended: true, bust: false, won: true };
      } else {
        if (next < 0) return { ended: true, bust: true, won: false };
        if (next === 0) return { ended: true, bust: false, won: true };
      }
      running = next;
    }
    return { ended: false, bust: false, won: false };
  }

  function updateSlots() {
    const preview = getPreviewState();
    for (let i = 1; i <= 3; i++) {
      const slot = document.getElementById(`${prefix}slot-${i}`);
      const val = document.getElementById(`${prefix}slot-val-${i}`);
      const dart = darts[i - 1];
      if (dart) {
        if (val) val.textContent = dart.label;
        if (slot) slot.classList.remove("active");
      } else {
        if (val) val.textContent = "-";
        if (slot) {
          if (!preview.ended && i === darts.length + 1) slot.classList.add("active");
          else slot.classList.remove("active");
        }
      }
    }
    const total = darts.reduce((acc, d) => acc + d.score, 0);
    const totalEl = document.getElementById(totalId);
    if (totalEl) {
      if (preview.bust) totalEl.textContent = "BUST (0)";
      else if (preview.won) totalEl.textContent = `${total} (CHECKOUT!)`;
      else totalEl.textContent = total;
    }
  }

  function reset() {
    darts = [];
    setMultiplier(1);
    updateSlots();
  }

  function handleDartInput(target) {
    if (darts.length >= 3) return;
    if (getPreviewState().ended) return;

    let mult = multiplier;
    let score = 0, isDouble = false, label = "";

    if (target === 0) { score = 0; label = "Miss"; }
    else if (target === 50) { score = 50; mult = 2; isDouble = true; label = "Bull"; }
    else if (target === 25) { score = 25; mult = 1; label = "25"; }
    else {
      if (mult === 3) label = `T${target}`;
      else if (mult === 2) { label = `D${target}`; isDouble = true; }
      else label = `${target}`;
      score = target * mult;
    }

    darts.push({ target, multiplier: mult, score, isDouble, label });
    setMultiplier(1);
    updateSlots();

    const preview = getPreviewState();
    if (preview.ended && opts.onCameraEarlyEnd) {
      opts.onCameraEarlyEnd({
        visitEndedEarly: true,
        bust: preview.bust,
        legWon: preview.won,
        dartsCount: darts.length
      });
    }
  }

  function init() {
    for (let i = 1; i <= 3; i++) {
      const slotEl = document.getElementById(`${prefix}slot-${i}`);
      if (slotEl) {
        if (opts.slotTitle) {
          slotEl.style.cursor = "pointer";
          slotEl.title = opts.slotTitle;
        }
        slotEl.addEventListener("click", () => {
          if (darts.length >= i) {
            darts.splice(i - 1);
            updateSlots();
          }
        });
      }
    }

    const targets = document.getElementById(targetsId);
    if (targets) {
      targets.innerHTML = "";
      const frag = document.createDocumentFragment();
      for (let i = 1; i <= 20; i++) {
        const btn = document.createElement("button");
        btn.className = targetClass;
        btn.textContent = i;
        btn.addEventListener("click", () => handleDartInput(i));
        frag.appendChild(btn);
      }
      const miss = document.createElement("button");
      miss.className = targetClass;
      miss.textContent = "Miss (0)";
      miss.addEventListener("click", () => handleDartInput(0));
      frag.appendChild(miss);

      const bull = document.createElement("button");
      bull.className = bull25Class;
      bull.textContent = "25";
      bull.addEventListener("click", () => handleDartInput(25));
      frag.appendChild(bull);

      const dbull = document.createElement("button");
      dbull.className = bull50Class;
      dbull.textContent = "Bull (50)";
      dbull.addEventListener("click", () => handleDartInput(50));
      frag.appendChild(dbull);
      targets.appendChild(frag);
    }

    const multS = document.getElementById(`${prefix}mult-single`);
    const multD = document.getElementById(`${prefix}mult-double`);
    const multT = document.getElementById(`${prefix}mult-triple`);
    if (multS) multS.addEventListener("click", () => setMultiplier(1));
    if (multD) multD.addEventListener("click", () => setMultiplier(2));
    if (multT) multT.addEventListener("click", () => setMultiplier(3));

    const clearBtn = document.getElementById(clearBtnId);
    if (clearBtn) clearBtn.addEventListener("click", reset);

    const submitBtn = document.getElementById(submitBtnId);
    if (submitBtn) {
      submitBtn.addEventListener("click", () => {
        if (darts.length === 0) return;
        const total = darts.reduce((acc, d) => acc + d.score, 0);
        const doubleAttempts = darts.filter(d => d.isDouble).length;
        if (opts.onSubmit({ total, dartsCount: darts.length, doubleAttempts, dartBreakdown: [...darts] }) !== false) {
          reset();
        }
      });
    }
  }

  return { reset, updateSlots, setMultiplier, handleDartInput, getPreviewState, init };
};

App.submitNumericScore = function(val, isBust = false) {
  const boardId = App.focusedBoardId || "1";
  const board = App.getBoard ? App.getBoard(boardId) : null;
  const match = (board && board.match) || App.activeMatch;
  if (!match || match.isFinished) return;
  if (match.isBullOffDue && match.isBullOffDue()) {
    App.openBullOffModal(boardId);
    return;
  }

  const enteredVal = parseInt(val, 10) || 0;
  const score = isBust ? enteredVal : parseInt(val, 10);
  if (!isBust && (isNaN(score) || score < 0 || score > 180)) {
    alert("Score must be between 0 and 180");
    return;
  }

  const pIdx = match.currentTurn;
  const currentScore = match.currentLeg.scores[pIdx];
  const canFinish = isFinishPossible(currentScore, match.doubleOut);
  const remaining = currentScore - score;

  if (!isBust && !isValidThreeDartScore(score)) {
    alert(`Invalid score: ${score} cannot be scored with 3 darts.`);
    return;
  }

  // Detect overthrow bust (remaining < 0, remaining === 1 on doubleOut, or remaining === 0 on bogey number)
  if (!isBust && (remaining < 0 || (match.doubleOut && remaining === 1) || (remaining === 0 && !canFinish))) {
    isBust = true;
  }

  const dartsSelEl = document.getElementById("numeric-darts-count");
  let defaultDartsCount = parseInt(dartsSelEl ? dartsSelEl.value : "3", 10) || 3;
  let explicitDartsCount = defaultDartsCount !== 3;
  const isCheckout = !isBust && (remaining === 0) && canFinish;

  // If visit ended in bust or checkout and user didn't manually change darts count from 3, use camera's captured dart count if 1 or 2
  const camDarts = (board && board.camera && typeof board.camera.capturedDarts === "number")
    ? board.camera.capturedDarts
    : (App.lastCameraCapturedDarts || 0);
  if ((isBust || isCheckout) && defaultDartsCount === 3 && camDarts >= 1 && camDarts <= 2) {
    defaultDartsCount = camDarts;
    explicitDartsCount = true;
  }

  const shouldPrompt = Boolean(match.doubleOut && canFinish && (match.trackDoubles || isCheckout));
  const capturedMatchId = match.id;
  const capturedHistoryLen = match.history.length;

  const executeVisit = (dblAttempts, dCount, forcedBust = isBust) => {
    const curBoard = App.getBoard ? App.getBoard(boardId) : null;
    const curMatch = (curBoard && curBoard.match) || App.activeMatch;
    if (!curMatch || curMatch.id !== capturedMatchId || curMatch.history.length !== capturedHistoryLen) {
      return;
    }
    curMatch.recordVisit({ score, dartsCount: dCount, doubleAttempts: dblAttempts, bust: forcedBust });
    const lastVisit = curMatch.history.length > 0 ? curMatch.history[curMatch.history.length - 1].visit : null;
    if (lastVisit && App.commitVisitToDataset) {
      App.commitVisitToDataset(lastVisit, curMatch, boardId);
    }

    const numInput = document.getElementById("input-numeric-score");
    if (numInput) numInput.value = "";
    if (dartsSelEl) dartsSelEl.value = "3";
    if (App.commitBoardUpdate) App.commitBoardUpdate(boardId);
    else App.renderScorer();

    const bullDue = Boolean(curMatch.isBullOffDue && curMatch.isBullOffDue());
    if (numInput) {
      if (!curMatch.isFinished && !bullDue && boardId === (App.focusedBoardId || "1")) {
        numInput.focus();
      } else {
        numInput.blur();
      }
    }
  };

  if (shouldPrompt && typeof App.openDoubleAttemptsModal === "function") {
    const playerName = (match.players && match.players[pIdx]) || (pIdx === 0 ? match.player1 : match.player2);
    App._pendingDoubleContext = { boardId, matchId: capturedMatchId, historyLength: capturedHistoryLen };
    App.openDoubleAttemptsModal({
      player: playerName,
      currentScore,
      score: isBust ? 0 : score,
      isBust,
      isCheckout,
      trackDoubles: match.trackDoubles,
      defaultDartsCount,
      explicitDartsCount,
      onConfirm: ({ doubleAttempts, dartsCount, bust }) => {
        App._pendingDoubleContext = null;
        executeVisit(doubleAttempts, dartsCount, Boolean(bust || isBust));
      }
    });
  } else {
    executeVisit(0, defaultDartsCount, isBust);
  }
};

App.initKeypad = function() {
  const keypadCtrl = App.createKeypadController({
    prefix: "",
    slotTitle: "Click to remove dart",
    getScoreState: () => {
      const match = App.activeMatch;
      if (!match || !match.currentLeg) return null;
      return {
        activeScore: match.currentLeg.scores[match.currentTurn],
        doubleOut: match.doubleOut
      };
    },
    onCameraEarlyEnd: (payload) => {
      const boardId = App.focusedBoardId || "1";
      const match = App.activeMatch;
      if (App.sync && match) {
        App.sync.sendCamera({ visitKey: match.getActiveVisitKey(), ...payload }, boardId);
      }
    },
    onSubmit: ({ total, dartsCount, doubleAttempts, dartBreakdown }) => {
      const boardId = App.focusedBoardId || "1";
      const board = App.getBoard ? App.getBoard(boardId) : null;
      const match = (board && board.match) || App.activeMatch;
      if (!match || match.isFinished) return false;
      if (match.isBullOffDue && match.isBullOffDue()) {
        App.openBullOffModal(boardId);
        return false;
      }
      match.recordVisit({ score: total, dartsCount, doubleAttempts, dartBreakdown });
      const lastVisit = match.history.length > 0 ? match.history[match.history.length - 1].visit : null;
      if (lastVisit && App.commitVisitToDataset) {
        App.commitVisitToDataset(lastVisit, match, boardId);
      }
      if (App.commitBoardUpdate) App.commitBoardUpdate(boardId);
      else App.renderScorer();
      return true;
    }
  });
  App.resetKeypad = keypadCtrl.reset;
  keypadCtrl.init();

  const tabNum = document.getElementById("tab-mode-numeric");
  const tabKey = document.getElementById("tab-mode-keypad");
  const wrapNum = document.getElementById("mode-numeric-wrap");
  const wrapKey = document.getElementById("mode-keypad-wrap");

  tabNum.addEventListener("click", () => {
    tabNum.classList.add("active"); tabKey.classList.remove("active");
    wrapNum.style.display = "flex"; wrapKey.style.display = "none";
    document.getElementById("input-numeric-score").focus();
  });

  tabKey.addEventListener("click", () => {
    tabKey.classList.add("active"); tabNum.classList.remove("active");
    wrapNum.style.display = "none"; wrapKey.style.display = "flex";
    keypadCtrl.updateSlots();
  });

  const numInput = document.getElementById("input-numeric-score");
  document.getElementById("btn-submit-numeric").addEventListener("click", () => App.submitNumericScore(numInput.value));
  numInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const dblModal = document.getElementById("modal-double-attempts");
      if (dblModal && dblModal.style.display === "flex") return;
      e.preventDefault();
      e.stopPropagation();
      App.submitNumericScore(numInput.value);
    }
  });
  document.getElementById("btn-bust-numeric").addEventListener("click", () => App.submitNumericScore(0, true));

  document.querySelectorAll(".common-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      numInput.value = btn.dataset.score;
      App.submitNumericScore(btn.dataset.score);
    });
  });
};
