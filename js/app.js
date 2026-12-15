// Application core, router, and state namespace
window.App = {
  sync: null,
  activeMatch: null,
  activeTournament: null,
  currentTournamentMatch: null,
  pendingTournamentMatch: null,
  views: null,
  navBtns: null,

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

  updateMatchInfoBadge: function(match) {
    if (!match) return;
    const starterName = match.startingPlayer === 1 ? match.player2 : match.player1;
    let info = `${match.startingScore} ${match.doubleOut ? "Double Out" : "Single Out"} (First to ${match.legsToWin}) • ${starterName} starts`;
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
      ["modal-match-finish", "modal-bull-off"].forEach(id => {
        const m = document.getElementById(id);
        if (m) m.style.display = "none";
      });
    }

    if (App.setInspectorActive) App.setInspectorActive(viewName === "inspector");

    if (viewName === "tourneyDash" && App.activeTournament && App.renderTournamentDashboard) {
      App.renderTournamentDashboard();
    } else if (viewName === "scorer" && App.activeMatch && App.renderScorer) {
      App.renderScorer();
    }

    if (App.activeTournament && (viewName === "tourneyDash" || viewName === "scorer")) {
      App.navBtns.midStats.style.display = "inline-flex";
    } else {
      App.navBtns.midStats.style.display = "none";
    }
  },

  openConnectPhoneModal: function() {
    const modal = document.getElementById("modal-connect-phone");
    if (!modal) return;
    modal.style.display = "flex";

    const qrImg = document.getElementById("phone-qr-img");
    const activeLabel = document.getElementById("phone-qr-active-label");
    const urlsContainer = document.getElementById("phone-urls-list");
    const offlineNotice = document.getElementById("phone-connect-offline");
    const onlineContent = document.getElementById("phone-connect-online");
    const fileTip = document.getElementById("phone-file-protocol-tip");
    const cameraTip = document.getElementById("phone-camera-tip");
    const tabRemote = document.getElementById("tab-qr-remote");
    const tabCamera = document.getElementById("tab-qr-camera");

    let currentMode = "remote";
    let cachedBase = "";
    let cachedData = null;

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

      if (tabRemote && tabCamera) {
        if (currentMode === "remote") {
          tabRemote.classList.add("active");
          tabCamera.classList.remove("active");
        } else {
          tabCamera.classList.add("active");
          tabRemote.classList.remove("active");
        }
      }

      function setActiveUrl(url) {
        if (qrImg) qrImg.src = `${base}/api/qr?data=${encodeURIComponent(url)}`;
        if (activeLabel) activeLabel.textContent = `Active QR: ${url}`;
        if (urlsContainer) {
          urlsContainer.querySelectorAll(".phone-url-row").forEach(r => {
            if (r.dataset.url === url) r.classList.add("active-url-row");
            else r.classList.remove("active-url-row");
          });
        }
      }

      let urls = [];
      if (currentMode === "camera") {
        urls = data.cameraUrls || (data.cameraHttpUrls || [`http://localhost:${data.port || 8000}/?screen=camera`]);
      } else {
        urls = data.urls || [`http://localhost:${data.port || 8000}/?screen=remote`];
      }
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
            navigator.clipboard.writeText(u).then(() => {
              copyBtn.textContent = "✓ Copied!";
              setTimeout(() => copyBtn.textContent = "📋 Copy", 1500);
            }).catch(() => {});
          });
          const selBtn = row.querySelector(".btn-select-qr");
          selBtn.addEventListener("click", () => setActiveUrl(u));
          row.querySelector(".phone-url-select").addEventListener("click", () => setActiveUrl(u));
          urlsContainer.appendChild(row);
        });
      }
    }

    if (tabRemote) {
      tabRemote.onclick = () => {
        currentMode = "remote";
        renderActiveTab();
      };
    }
    if (tabCamera) {
      tabCamera.onclick = () => {
        currentMode = "camera";
        renderActiveTab();
      };
    }

    if (window.SyncHub && typeof window.SyncHub.discoverServer === "function") {
      window.SyncHub.discoverServer(true).then(base => {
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
        if (onlineContent) onlineContent.style.display = "none";
        if (offlineNotice) offlineNotice.style.display = "block";
      });
    }
  },

  startMatch: function(config) {
    App.activeMatch = new DartsMatch(config);
    App.updateMatchInfoBadge(App.activeMatch);
    App.resetKeypad();
    App.renderScorer();
    App.showView("scorer");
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
      if (App.activeMatch && !App.activeMatch.isFinished) App.showView("scorer");
      else App.showView("matchSetup");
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
    if (navConnectPhone) navConnectPhone.addEventListener("click", App.openConnectPhoneModal);

    const themeBtn = document.getElementById("btn-theme-toggle");
    if (themeBtn) themeBtn.addEventListener("click", App.toggleTheme);
    try {
      App.applyTheme(localStorage.getItem("darts_theme") === "light" ? "light" : "dark");
    } catch (e) {}

    const btnHomeConnect = document.getElementById("btn-home-connect-phone");
    if (btnHomeConnect) btnHomeConnect.addEventListener("click", App.openConnectPhoneModal);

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

    document.getElementById("btn-launch-match").addEventListener("click", () => {
      const p1 = document.getElementById("setup-p1-name").value.trim() || "Player 1";
      const p2 = document.getElementById("setup-p2-name").value.trim() || "Player 2";
      const typeVal = document.getElementById("setup-game-type").value;
      let startingScore = parseInt(typeVal, 10);
      if (typeVal === "custom") startingScore = parseInt(document.getElementById("setup-custom-score").value, 10) || 501;
      const legsToWin = parseInt(document.getElementById("setup-legs-to-win").value, 10) || 3;
      const doubleOut = document.getElementById("setup-out-mode").value === "double";
      const trackDoubles = document.getElementById("setup-track-doubles").checked;
      const bullOff = setupBullToggle && setupBullToggle.checked;
      const bullOffAfterRounds = bullOff ? (parseInt(document.getElementById("setup-bull-off-rounds").value, 10) || 15) : 0;

      App.currentTournamentMatch = null;
      document.getElementById("tournament-context-badge").style.display = "none";
      App.promptMatchStarter({ player1: p1, player2: p2, startingScore, legsToWin, doubleOut, trackDoubles, bullOffAfterRounds });
    });
  },

  init: function() {
    const screen = new URLSearchParams(location.search).get("screen") || location.hash.slice(1);
    if (screen === "display") {
      App.initSpectator();
    } else if (screen === "remote") {
      App.initRemote();
    } else if (screen === "camera") {
      App.initCamera();
    } else if (screen === "inspector") {
      App.initInspector(true);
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
      App.showView("home");
    }
  }
};
