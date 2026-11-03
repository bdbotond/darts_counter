// Keypad and score input controller
window.App = window.App || {};

App.keypadDarts = [];
App.currentMultiplier = 1;
let selectedDoubleAttempts = 0;

App.submitNumericScore = function(val, isBust = false) {
  const match = App.activeMatch;
  if (!match || match.isFinished) return;
  if (match.bullOffAfterRounds > 0 &&
      match.currentLeg.visits[0].length >= match.bullOffAfterRounds &&
      match.currentLeg.visits[1].length >= match.bullOffAfterRounds) {
    App.openBullOffModal();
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

  if (!isBust && typeof isValidThreeDartScore === "function" && !isValidThreeDartScore(score)) {
    alert(`Invalid score: ${score} cannot be scored with 3 darts.`);
    return;
  }

  // Detect overthrow bust (remaining < 0, remaining === 1 on doubleOut, or remaining === 0 on bogey number)
  if (!isBust && (remaining < 0 || (match.doubleOut && remaining === 1) || (remaining === 0 && !canFinish))) {
    isBust = true;
  }

  const dartsSelEl = document.getElementById("numeric-darts-count");
  let defaultDartsCount = parseInt(dartsSelEl ? dartsSelEl.value : "3", 10) || 3;
  const isCheckout = !isBust && (remaining === 0) && canFinish;

  // If visit ended in bust or checkout and user didn't manually change darts count from 3, use camera's captured dart count if 1 or 2
  if ((isBust || isCheckout) && defaultDartsCount === 3 && App.lastCameraCapturedDarts >= 1 && App.lastCameraCapturedDarts <= 2) {
    defaultDartsCount = App.lastCameraCapturedDarts;
  }

  const shouldPrompt = Boolean(match.trackDoubles && match.doubleOut && canFinish);

  const executeVisit = (dblAttempts, dCount) => {
    match.recordVisit({ score, dartsCount: dCount, doubleAttempts: dblAttempts, bust: isBust });
    const lastVisit = match.history.length > 0 ? match.history[match.history.length - 1].visit : null;
    if (lastVisit && App.commitVisitToDataset) {
      App.commitVisitToDataset(lastVisit, match);
    }

    const numInput = document.getElementById("input-numeric-score");
    numInput.value = "";
    selectedDoubleAttempts = 0;
    document.querySelectorAll(".double-count-btn").forEach((b, idx) => {
      if (idx === 0) b.classList.add("selected");
      else b.classList.remove("selected");
    });
    if (dartsSelEl) dartsSelEl.value = "3";
    App.renderScorer();

    const bullDue = match.bullOffAfterRounds > 0 &&
      match.currentLeg.visits[0].length >= match.bullOffAfterRounds &&
      match.currentLeg.visits[1].length >= match.bullOffAfterRounds;
    if (!match.isFinished && !bullDue) {
      numInput.focus();
    } else {
      numInput.blur();
    }
  };

  if (shouldPrompt && typeof App.openDoubleAttemptsModal === "function") {
    const playerName = pIdx === 0 ? match.player1 : match.player2;
    App.openDoubleAttemptsModal({
      player: playerName,
      currentScore,
      score: isBust ? 0 : score,
      isBust,
      isCheckout,
      defaultDartsCount,
      onConfirm: ({ doubleAttempts, dartsCount }) => {
        executeVisit(doubleAttempts, dartsCount);
      }
    });
  } else {
    executeVisit(selectedDoubleAttempts, defaultDartsCount);
  }
};

App.setMultiplier = function(mult) {
  App.currentMultiplier = mult;
  const multSingle = document.getElementById("mult-single");
  const multDouble = document.getElementById("mult-double");
  const multTriple = document.getElementById("mult-triple");
  [multSingle, multDouble, multTriple].forEach(b => b.classList.remove("active"));
  if (mult === 1) multSingle.classList.add("active");
  else if (mult === 2) multDouble.classList.add("active");
  else if (mult === 3) multTriple.classList.add("active");
};

App.getKeypadPreviewState = function() {
  const match = App.activeMatch;
  if (!match || !match.currentLeg) return { ended: false, bust: false, won: false };
  let running = match.currentLeg.scores[match.currentTurn];
  for (let i = 0; i < App.keypadDarts.length; i++) {
    const d = App.keypadDarts[i];
    const next = running - d.score;
    if (match.doubleOut) {
      if (next < 0 || next === 1 || (next === 0 && !d.isDouble)) return { ended: true, bust: true, won: false };
      if (next === 0 && d.isDouble) return { ended: true, bust: false, won: true };
    } else {
      if (next < 0) return { ended: true, bust: true, won: false };
      if (next === 0) return { ended: true, bust: false, won: true };
    }
    running = next;
  }
  return { ended: false, bust: false, won: false };
};

App.handleDartInput = function(target) {
  if (App.keypadDarts.length >= 3) return;
  if (App.getKeypadPreviewState().ended) return;

  let mult = App.currentMultiplier;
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

  App.keypadDarts.push({ target, multiplier: mult, score, isDouble, label });
  App.setMultiplier(1);
  App.updateKeypadSlots();

  // If bust or checkout occurred in <3 darts, notify camera to disarm remaining darts for this visit
  const preview = App.getKeypadPreviewState();
  if (preview.ended && App.sync && App.activeMatch) {
    App.sync.sendCamera({
      visitKey: App.activeMatch.getActiveVisitKey(),
      visitEndedEarly: true,
      bust: preview.bust,
      legWon: preview.won,
      dartsCount: App.keypadDarts.length
    });
  }
};

App.updateKeypadSlots = function() {
  const preview = App.getKeypadPreviewState();
  for (let i = 1; i <= 3; i++) {
    const slot = document.getElementById(`slot-${i}`);
    const val = document.getElementById(`slot-val-${i}`);
    const dart = App.keypadDarts[i - 1];
    if (dart) {
      val.textContent = dart.label;
      slot.classList.remove("active");
    } else {
      val.textContent = "-";
      if (!preview.ended && i === App.keypadDarts.length + 1) slot.classList.add("active");
      else slot.classList.remove("active");
    }
  }
  const total = App.keypadDarts.reduce((acc, d) => acc + d.score, 0);
  const totalEl = document.getElementById("keypad-visit-total");
  if (preview.bust) totalEl.textContent = "BUST (0)";
  else if (preview.won) totalEl.textContent = `${total} (CHECKOUT!)`;
  else totalEl.textContent = total;
};

App.resetKeypad = function() {
  App.keypadDarts = [];
  App.setMultiplier(1);
  App.updateKeypadSlots();
};

App.initKeypad = function() {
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
    App.updateKeypadSlots();
  });

  for (let i = 1; i <= 3; i++) {
    const slotEl = document.getElementById(`slot-${i}`);
    if (slotEl) {
      slotEl.style.cursor = "pointer";
      slotEl.title = "Click to remove dart";
      slotEl.addEventListener("click", () => {
        if (App.keypadDarts.length >= i) {
          App.keypadDarts.splice(i - 1);
          App.updateKeypadSlots();
        }
      });
    }
  }

  const numInput = document.getElementById("input-numeric-score");
  document.querySelectorAll(".double-count-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".double-count-btn").forEach(b => b.classList.remove("selected"));
      btn.classList.add("selected");
      selectedDoubleAttempts = parseInt(btn.dataset.count, 10);
    });
  });

  document.getElementById("btn-submit-numeric").addEventListener("click", () => App.submitNumericScore(numInput.value));
  numInput.addEventListener("keydown", (e) => { if (e.key === "Enter") App.submitNumericScore(numInput.value); });
  document.getElementById("btn-bust-numeric").addEventListener("click", () => App.submitNumericScore(0, true));

  document.querySelectorAll(".common-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      numInput.value = btn.dataset.score;
      App.submitNumericScore(btn.dataset.score);
    });
  });

  const targets = document.getElementById("keypad-targets");
  targets.innerHTML = "";
  const frag = document.createDocumentFragment();
  for (let i = 1; i <= 20; i++) {
    const btn = document.createElement("button");
    btn.className = "target-btn";
    btn.textContent = i;
    btn.addEventListener("click", () => App.handleDartInput(i));
    frag.appendChild(btn);
  }
  const miss = document.createElement("button");
  miss.className = "target-btn";
  miss.textContent = "Miss (0)";
  miss.addEventListener("click", () => App.handleDartInput(0));
  frag.appendChild(miss);

  const bull = document.createElement("button");
  bull.className = "target-btn bull";
  bull.textContent = "25";
  bull.addEventListener("click", () => App.handleDartInput(25));
  frag.appendChild(bull);

  const dbull = document.createElement("button");
  dbull.className = "target-btn d-bull";
  dbull.textContent = "Bull (50)";
  dbull.addEventListener("click", () => App.handleDartInput(50));
  frag.appendChild(dbull);
  targets.appendChild(frag);

  document.getElementById("mult-single").addEventListener("click", () => App.setMultiplier(1));
  document.getElementById("mult-double").addEventListener("click", () => App.setMultiplier(2));
  document.getElementById("mult-triple").addEventListener("click", () => App.setMultiplier(3));

  document.getElementById("btn-clear-keypad-darts").addEventListener("click", App.resetKeypad);
  document.getElementById("btn-submit-keypad-visit").addEventListener("click", () => {
    const match = App.activeMatch;
    if (App.keypadDarts.length === 0 || !match || match.isFinished) return;
    if (match.bullOffAfterRounds > 0 &&
        match.currentLeg.visits[0].length >= match.bullOffAfterRounds &&
        match.currentLeg.visits[1].length >= match.bullOffAfterRounds) {
      App.openBullOffModal();
      return;
    }
    const total = App.keypadDarts.reduce((acc, d) => acc + d.score, 0);
    const doubleAttempts = App.keypadDarts.filter(d => d.isDouble).length;
    match.recordVisit({ score: total, dartsCount: App.keypadDarts.length, doubleAttempts, dartBreakdown: [...App.keypadDarts] });
    const lastVisit = match.history.length > 0 ? match.history[match.history.length - 1].visit : null;
    if (lastVisit && App.commitVisitToDataset) {
      App.commitVisitToDataset(lastVisit, match);
    }
    App.resetKeypad();
    App.renderScorer();
  });
};
