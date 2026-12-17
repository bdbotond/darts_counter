// PC Camera Inspector controller (4th nav tab & standalone ?screen=inspector)
window.App = window.App || {};

App.initInspector = function(standalone = false) {
  let isActive = false;
  let retryTimer = null;
  let liveCheckTimer = null;

  const liveImg = document.getElementById("insp-live-img");
  const placeholder = document.getElementById("insp-live-placeholder");
  const streamBadge = document.getElementById("insp-stream-badge");
  const visitBadge = document.getElementById("insp-visit-badge");
  const btnOpenTab = document.getElementById("insp-btn-open-tab");
  const btnResetTurn = document.getElementById("insp-btn-reset-turn");
  const btnRefreshHistory = document.getElementById("insp-btn-refresh-history");
  const btnFit = document.getElementById("insp-btn-fit");
  const boardSelect = document.getElementById("insp-board-select");
  const mainContainer = document.querySelector("#main-app-container > main.container");

  if (standalone) {
    App.inspectorBoardId = (App.getUrlBoardId && App.getUrlBoardId()) || "1";
  }

  function switchStandaloneBoard(newBid) {
    const target = String(newBid || "1");
    App.inspectorBoardId = target;
    App.currentVisitKey = "";
    if (App.renderInspectorScore) App.renderInspectorScore(null);
    if (App.renderCameraThumbStrip) App.renderCameraThumbStrip("insp", [null, null, null], true, true, target);
    const inspCount = document.getElementById("insp-staged-count");
    if (inspCount) inspCount.textContent = "0/3";
    if (App.setUrlBoardParam) App.setUrlBoardParam(target);
    if (App.sync) App.sync.setBoard(target);
    if (isActive) {
      stopStream();
      startStream();
    }
  }

  function populateBoardSelect(count = null) {
    if (!boardSelect) return;
    const total = count || (App.boardCount || 1);
    const cur = String(App.inspectorBoardId || "1");
    boardSelect.innerHTML = "";
    for (let i = 1; i <= total; i++) {
      const opt = document.createElement("option");
      opt.value = String(i);
      opt.textContent = `Board ${i}`;
      boardSelect.appendChild(opt);
    }
    const nextVal = (parseInt(cur, 10) <= total) ? cur : "1";
    boardSelect.value = nextVal;
    boardSelect.style.display = total > 1 ? "inline-block" : "none";
    if (standalone && cur !== nextVal) {
      switchStandaloneBoard(nextVal);
    } else {
      App.inspectorBoardId = nextVal;
    }
  }

  function setStreamState(live) {
    if (liveImg) liveImg.classList.toggle("is-live", Boolean(live));
    if (placeholder) placeholder.style.display = live ? "none" : "flex";
    if (streamBadge) {
      streamBadge.textContent = live ? "🟢 Live Camera Stream" : "⏳ Waiting for camera stream...";
      streamBadge.className = `cam-badge ${live ? "cam-badge-ready" : "cam-badge-waiting"}`;
    }
  }

  let streamAbort = null;
  let activeBlobUrl = null;
  let historyReqSeq = 0;

  function findHeaderEnd(buf) {
    for (let i = 0; i <= buf.length - 4; i++) {
      if (buf[i] === 13 && buf[i + 1] === 10 && buf[i + 2] === 13 && buf[i + 3] === 10) return i;
    }
    return -1;
  }

  function startStream() {
    if (!liveImg || !isActive) return;
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    if (liveCheckTimer) { clearInterval(liveCheckTimer); liveCheckTimer = null; }
    if (streamAbort) { try { streamAbort.abort(); } catch (e) {} streamAbort = null; }
    const ctrl = new AbortController();
    streamAbort = ctrl;
    const base = (App.sync && App.sync.serverBase) || "";
    const bid = String(App.inspectorBoardId || "1");
    const url = `${base}/api/camera/stream?board=${encodeURIComponent(bid)}&t=${Date.now()}`;

    (async () => {
      try {
        const res = await fetch(url, { cache: "no-store", signal: ctrl.signal });
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        const reader = res.body.getReader();
        let buf = new Uint8Array(0);
        const decoder = new TextDecoder("ascii");
        while (!ctrl.signal.aborted && isActive) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value && value.length) {
            const next = new Uint8Array(buf.length + value.length);
            next.set(buf);
            next.set(value, buf.length);
            buf = next;
          }
          while (true) {
            const hdrEnd = findHeaderEnd(buf);
            if (hdrEnd === -1) break;
            const hdrText = decoder.decode(buf.subarray(0, hdrEnd));
            const m = /Content-Length:\s*(\d+)/i.exec(hdrText);
            if (!m) {
              buf = buf.subarray(hdrEnd + 4);
              continue;
            }
            const len = parseInt(m[1], 10);
            const bodyStart = hdrEnd + 4;
            if (buf.length < bodyStart + len) break;
            const jpegBytes = buf.subarray(bodyStart, bodyStart + len);
            buf = buf.subarray(bodyStart + len);
            const blobUrl = URL.createObjectURL(new Blob([jpegBytes], { type: "image/jpeg" }));
            const prevUrl = activeBlobUrl;
            activeBlobUrl = blobUrl;
            liveImg.src = blobUrl;
            setStreamState(true);
            if (prevUrl) URL.revokeObjectURL(prevUrl);
          }
        }
      } catch (e) {}
      if (!ctrl.signal.aborted && isActive) {
        setStreamState(false);
        retryTimer = setTimeout(startStream, 2000);
      }
    })();
  }

  function stopStream() {
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    if (liveCheckTimer) { clearInterval(liveCheckTimer); liveCheckTimer = null; }
    if (streamAbort) { try { streamAbort.abort(); } catch (e) {} streamAbort = null; }
    if (activeBlobUrl) { URL.revokeObjectURL(activeBlobUrl); activeBlobUrl = null; }
    if (liveImg) {
      liveImg.onload = null;
      liveImg.onerror = null;
      liveImg.removeAttribute("src");
    }
    setStreamState(false);
  }

  App.renderInspectorScore = function(state) {
    const grid2p = document.getElementById("insp-score-grid-2p");
    const gridMulti = document.getElementById("insp-score-grid-multi");
    const p1Box = document.getElementById("insp-p1-box");
    const p2Box = document.getElementById("insp-p2-box");
    const statusEl = document.getElementById("insp-match-status");

    if (!state || !state.id || state.active === false) {
      if (standalone) App.currentVisitKey = "";
      if (visitBadge) visitBadge.textContent = "No Active Match";
      if (statusEl) statusEl.textContent = "Waiting for match";
      if (grid2p) grid2p.style.display = "";
      if (gridMulti) gridMulti.style.display = "none";
      if (p1Box) p1Box.classList.remove("active-turn");
      if (p2Box) p2Box.classList.remove("active-turn");
      return;
    }

    const vk = state.activeVisitKey || `${state.id}_L${state.currentLegIndex || 1}_V${state.currentVisitNumber || 1}`;
    if (standalone) App.currentVisitKey = vk;
    if (visitBadge) visitBadge.textContent = vk;

    const players = App.getMatchPlayers(state);
    const legs = App.getMatchLegs(state);

    if (players.length === 2) {
      if (grid2p) grid2p.style.display = "";
      if (gridMulti) gridMulti.style.display = "none";
      const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
      setTxt("insp-p1-name", players[0]);
      setTxt("insp-p2-name", players[1]);
      setTxt("insp-p1-score", state.scores[0]);
      setTxt("insp-p2-score", state.scores[1]);
      setTxt("insp-p1-legs", `${legs[0]} / ${state.legsToWin}`);
      setTxt("insp-p2-legs", `${legs[1]} / ${state.legsToWin}`);
      if (p1Box && p2Box) {
        p1Box.classList.toggle("active-turn", !state.isFinished && state.currentTurn === 0);
        p2Box.classList.toggle("active-turn", !state.isFinished && state.currentTurn === 1);
      }
    } else if (gridMulti) {
      if (grid2p) grid2p.style.display = "none";
      gridMulti.style.display = "grid";
      gridMulti.innerHTML = "";
      const frag = document.createDocumentFragment();
      players.forEach((name, idx) => {
        const box = document.createElement("div");
        box.className = "insp-player-box" + (!state.isFinished && state.currentTurn === idx ? " active-turn" : "");
        box.innerHTML = `
          <div class="insp-player-head">
            <span>${App.escapeHtml(name)}</span>
            <span class="insp-player-legs">${legs[idx] ?? 0} / ${state.legsToWin}</span>
          </div>
          <div class="insp-player-score">${state.scores[idx]}</div>
        `;
        frag.appendChild(box);
      });
      gridMulti.appendChild(frag);
    }

    if (statusEl) {
      if (state.isFinished) statusEl.textContent = `🏆 Winner: ${state.winner}`;
      else statusEl.textContent = `${players[state.currentTurn] || players[0]}'s Turn • Leg ${state.currentLegIndex || 1}`;
    }
  };

  App.refreshInspectorHistory = async function() {
    if (!isActive) return;
    const reqSeq = ++historyReqSeq;
    const listEl = document.getElementById("insp-saved-list");
    const countEl = document.getElementById("insp-saved-count");
    if (!listEl) return;

    const base = (App.sync && App.sync.serverBase) || "";
    try {
      const res = await fetch(`${base}/api/dataset/recent?limit=15`, { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (reqSeq !== historyReqSeq || !isActive) return;
      const visits = Array.isArray(data.visits) ? data.visits : [];
      if (countEl) countEl.textContent = `${visits.length} visit${visits.length === 1 ? "" : "s"}`;

      if (!visits.length) {
        listEl.innerHTML = `<div style="color: var(--text-muted); font-size: 0.85rem; text-align: center; padding: 1rem;">No saved labeled visits yet.</div>`;
        return;
      }

      const esc = App.escapeHtml;
      listEl.innerHTML = "";
      const frag = document.createDocumentFragment();
      visits.forEach(v => {
        const row = document.createElement("div");
        row.className = "insp-visit-row";
        const scoreTag = v.isBust ? `BUST (${v.enteredScore})` : `${v.visitTotal} pts`;
        const outcomeTag = v.outcome && v.outcome !== "NORMAL" ? ` • ${v.outcome}` : "";
        row.innerHTML = `
          <div class="insp-visit-head">
            <strong>${esc(v.player || "Player")} <span style="color:var(--text-muted); font-weight:400;">L${v.leg} V${v.visit}</span></strong>
            <span style="color:${v.isBust ? "var(--danger, #f85149)" : "var(--accent-gold)"}; font-weight:700;">${esc(scoreTag + outcomeTag)}</span>
          </div>
          <div class="insp-visit-darts"></div>
        `;
        const dartsWrap = row.querySelector(".insp-visit-darts");
        (v.darts || []).forEach(d => {
          const tile = document.createElement("div");
          tile.className = "insp-dart-tile";
          const imgUrl = d.imageUrl && d.imageUrl.startsWith("/") ? `${base}${d.imageUrl}` : (d.imageUrl || "");
          if (imgUrl) {
            const img = document.createElement("img");
            img.src = imgUrl;
            img.alt = d.label || `d${d.dartIndex}`;
            img.loading = "lazy";
            tile.appendChild(img);
            tile.addEventListener("click", () => App.openCamLightbox && App.openCamLightbox(imgUrl));
          }
          const chip = document.createElement("span");
          chip.className = "insp-dart-chip";
          chip.textContent = `d${d.dartIndex}: ${d.label || "?"}`;
          tile.appendChild(chip);
          dartsWrap.appendChild(tile);
        });
        frag.appendChild(row);
      });
      listEl.appendChild(frag);
    } catch (e) {}
  };

  async function syncStagedThumbs() {
    const bid = String(App.inspectorBoardId || "1");
    const board = (!standalone && App.getBoard) ? App.getBoard(bid) : null;
    const boardMatch = board ? board.match : null;
    const vk = (boardMatch && boardMatch.getActiveVisitKey)
      ? boardMatch.getActiveVisitKey()
      : (App.currentVisitKey || "");
    if (!vk) {
      App.renderCameraThumbStrip("insp", [null, null, null], true, true, bid);
      const inspCount = document.getElementById("insp-staged-count");
      if (inspCount) inspCount.textContent = "0/3";
      return;
    }
    const base = (App.sync && App.sync.serverBase) || "";
    const reqBid = bid;
    const reqVk = vk;
    try {
      const res = await fetch(`${base}/api/camera/state?visitKey=${encodeURIComponent(reqVk)}&board=${encodeURIComponent(reqBid)}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (String(App.inspectorBoardId || "1") !== reqBid) return;
      const curBoard = (!standalone && App.getBoard) ? App.getBoard(reqBid) : null;
      const curVk = (curBoard && curBoard.match && curBoard.match.getActiveVisitKey)
        ? curBoard.match.getActiveVisitKey()
        : (App.currentVisitKey || "");
      if (curVk !== reqVk) return;
      data.boardId = reqBid;
      if (App.updateCameraBadge) App.updateCameraBadge(data);
    } catch (e) {}
  }

  App.setInspectorActive = function(active) {
    isActive = Boolean(active);
    if (mainContainer) {
      mainContainer.classList.toggle("insp-fullbleed", isActive);
      mainContainer.classList.toggle("insp-standalone", isActive && standalone);
    }
    if (isActive) {
      if (!standalone) populateBoardSelect();
      startStream();
      const bid = String(App.inspectorBoardId || "1");
      if (!standalone && App.getBoardStatePayload) {
        App.renderInspectorScore(App.getBoardStatePayload(bid));
      } else if (App.activeMatch && App.activeMatch.getStatePayload) {
        App.renderInspectorScore(App.activeMatch.getStatePayload());
      } else {
        App.renderInspectorScore(null);
      }
      syncStagedThumbs();
      App.refreshInspectorHistory();
    } else {
      stopStream();
    }
  };

  if (btnFit && liveImg) {
    btnFit.addEventListener("click", () => {
      const cover = liveImg.classList.toggle("fit-cover");
      btnFit.textContent = cover ? "⤡ Fit" : "⤢ Fill";
    });
  }

  if (btnOpenTab) {
    if (standalone) {
      btnOpenTab.style.display = "none";
    } else {
      btnOpenTab.addEventListener("click", () => {
        const bid = String(App.inspectorBoardId || "1");
        const baseUrl = window.location.href.split("?")[0].split("#")[0];
        window.open(`${baseUrl}?screen=inspector&board=${encodeURIComponent(bid)}`, `DartsCameraInspector_board_${bid}`);
      });
    }
  }

  if (boardSelect) {
    boardSelect.addEventListener("change", () => {
      const nextBid = boardSelect.value || "1";
      if (standalone) {
        switchStandaloneBoard(nextBid);
        return;
      }
      App.inspectorBoardId = nextBid;
      if (App.getBoardStatePayload) {
        App.renderInspectorScore(App.getBoardStatePayload(App.inspectorBoardId));
      }
      if (isActive) {
        stopStream();
        startStream();
        syncStagedThumbs();
      }
    });
  }

  if (btnResetTurn) {
    btnResetTurn.addEventListener("click", () => {
      if (App.discardStagedDart) App.discardStagedDart(null, App.inspectorBoardId || "1");
    });
  }

  if (btnRefreshHistory) {
    btnRefreshHistory.addEventListener("click", () => App.refreshInspectorHistory());
  }

  if (standalone) {
    const header = document.querySelector("#main-app-container .app-header");
    if (header) header.style.display = "none";
    document.querySelectorAll("#main-app-container main > section").forEach(s => { s.style.display = "none"; });
    const viewEl = document.getElementById("view-inspector");
    if (viewEl) viewEl.style.display = "block";

    const sync = new SyncHub(false, { mode: "board", boardId: App.inspectorBoardId || "1" });
    App.sync = sync;
    sync.onBoardConfig((cfg) => {
      if (cfg && cfg.boardCount) populateBoardSelect(cfg.boardCount);
    });
    sync.onState((state) => {
      App.renderInspectorScore(state);
      syncStagedThumbs();
    });
    sync.onCamera((payload) => {
      if (App.updateCameraBadge) App.updateCameraBadge(payload);
    });
    sync.request(App.inspectorBoardId || "1");
    App.setInspectorActive(true);
  }
};
