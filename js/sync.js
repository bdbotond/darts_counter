// Realtime Sync Hub with dual transport: BroadcastChannel (local tabs) + HTTP SSE / POST (network)
// Supports multi-board isolation (host | overview | board modes)
const SYNC_CHANNEL = "darts_scoreboard_channel";

class SyncHub {
  constructor(isHost, options = {}) {
    this.isHost = Boolean(isHost);
    this.mode = this.isHost ? "host" : (options.mode || "board");
    this.boardId = (!this.isHost && options.boardId) ? String(options.boardId) : null;

    this.stateListeners = [];
    this.allBoardsListeners = [];
    this.actionListeners = [];
    this.cameraListeners = [];
    this.tournamentListeners = [];
    this.boardConfigListeners = [];
    this.requestListeners = [];
    this.openListeners = [];
    this.hostConflictListeners = [];

    this.latest = null;
    this.latestByBoard = {};
    this.latestTournament = null;
    this.latestBoardConfig = null;
    this.seenMsgIds = new Set();
    this.eventSource = null;
    this.tabId = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    this._lastPolledGameSigs = {};
    this._lastPolledCamSigs = {};
    this._lastPolledBoardConfigSig = "";
    this._lastPolledTourneySig = "";

    // 1. BroadcastChannel (fast local tab sync)
    try {
      this.bc = new BroadcastChannel(SYNC_CHANNEL);
      this.bc.onmessage = (e) => this.handleIncoming(e.data, "bc");
      if (this.isHost) {
        this.bc.postMessage({ type: "HOST_HELLO", tabId: this.tabId });
      }
    } catch (e) {
      this.bc = null;
    }

    // 2. Server-Sent Events (cross-device over Wi-Fi / Hotspot / Bluetooth)
    this.serverBase = "";
    this.initNetworkTransport();
  }

  static async discoverServer(forceRefresh = false) {
    if (!forceRefresh && SyncHub._serverBase !== undefined) {
      return SyncHub._serverBase;
    }

    // 1. Try relative if served over http/https
    if (typeof window !== "undefined" && window.location && window.location.protocol.startsWith("http")) {
      try {
        const res = await fetch("/api/info", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          SyncHub._serverBase = "";
          SyncHub._serverInfo = data;
          return "";
        }
      } catch (e) {}
    }

    // 2. Fallback to localhost:8000 and 127.0.0.1:8000 (e.g. when opened via file:// or another port)
    for (const host of ["http://localhost:8000", "http://127.0.0.1:8000"]) {
      try {
        const res = await fetch(`${host}/api/info`, { cache: "no-store", mode: "cors" });
        if (res.ok) {
          const data = await res.json();
          SyncHub._serverBase = host;
          SyncHub._serverInfo = data;
          return host;
        }
      } catch (e) {}
    }

    SyncHub._serverBase = undefined;
    SyncHub._serverInfo = null;
    return null;
  }

  async initNetworkTransport() {
    if (this._initializing) return;
    this._initializing = true;
    try {
      this.serverAvailable = false;
      const base = await SyncHub.discoverServer();
      if (base === null) return;

      this.serverBase = base;
      this.serverAvailable = true;
      this.startEventSource();
      if (!this.isHost) {
        this.startPollFallback();
      }
    } finally {
      this._initializing = false;
    }
  }

  reconnect() {
    if (this.eventSource && this.eventSource.readyState !== EventSource.CLOSED) return;
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    this.initNetworkTransport();
  }

  setBoard(boardId) {
    if (this.isHost) return;
    this.boardId = boardId ? String(boardId) : null;
    this._lastPolledGameSigs = {};
    this._lastPolledCamSigs = {};
    if (this.eventSource) {
      try { this.eventSource.close(); } catch (e) {}
      this.eventSource = null;
    }
    if (this.serverAvailable) {
      this.startEventSource();
    }
    this.request(this.boardId);
  }

  _buildEventsUrl() {
    const base = this.serverBase || "";
    if (this.mode === "host") return `${base}/api/events?role=host`;
    if (this.mode === "overview") return `${base}/api/events?role=overview`;
    if (this.mode === "board" && this.boardId) return `${base}/api/events?board=${encodeURIComponent(this.boardId)}`;
    return `${base}/api/events?role=overview`;
  }

  _gameSig(st) {
    if (!st) return "";
    return JSON.stringify([
      st.id, st.boardId, st.activeVisitKey, st.historyLength, st.currentTurn,
      st.startingPlayer, st.isFinished, st.active, st.isBullOffDue,
      st.players, st.scores, st.legsWon, st.bullOffThrows
    ]);
  }

  startPollFallback() {
    if (this.isHost || this._pollTimer) return;
    const poll = async () => {
      if (this.eventSource && this.eventSource.readyState === EventSource.OPEN) return;
      const reqBoardId = this.boardId;
      const reqMode = this.mode;
      try {
        const q = (reqMode === "board" && reqBoardId) ? `?board=${encodeURIComponent(reqBoardId)}` : "";
        const res = await fetch((this.serverBase || "") + "/api/state" + q, { cache: "no-store" });
        if (!res.ok) return;
        this.serverAvailable = true;
        const data = await res.json();
        if ((this.eventSource && this.eventSource.readyState === EventSource.OPEN) || this.boardId !== reqBoardId || this.mode !== reqMode) {
          return;
        }

        if (data.boardConfig) {
          const bcs = JSON.stringify(data.boardConfig);
          if (bcs !== this._lastPolledBoardConfigSig) {
            this._lastPolledBoardConfigSig = bcs;
            this.handleIncoming({ type: "BOARD_CONFIG", payload: data.boardConfig }, "poll");
          }
        }
        if (data.tournamentState !== undefined) {
          const ts = JSON.stringify(data.tournamentState);
          if (ts !== this._lastPolledTourneySig) {
            this._lastPolledTourneySig = ts;
            this.handleIncoming({ type: "TOURNAMENT_STATE", payload: data.tournamentState }, "poll");
          }
        }
        if (reqMode === "board" && reqBoardId) {
          const gamePayload = data.gameState || { active: false, boardId: reqBoardId };
          const sig = this._gameSig(gamePayload);
          if (sig !== this._lastPolledGameSigs[reqBoardId]) {
            this._lastPolledGameSigs[reqBoardId] = sig;
            this.handleIncoming({ type: "GAME_STATE", boardId: reqBoardId, payload: gamePayload }, "poll");
          }
          if (data.cameraState) {
            const csig = JSON.stringify(data.cameraState);
            if (csig !== this._lastPolledCamSigs[reqBoardId]) {
              this._lastPolledCamSigs[reqBoardId] = csig;
              this.handleIncoming({ type: "CAMERA_STATE", boardId: reqBoardId, payload: data.cameraState }, "poll");
            }
          } else if (this._lastPolledCamSigs[reqBoardId]) {
            this._lastPolledCamSigs[reqBoardId] = "";
            this.handleIncoming({
              type: "CAMERA_STATE",
              boardId: reqBoardId,
              payload: { boardId: reqBoardId, capturedDarts: 0, thumbs: [null, null, null], reset: true }
            }, "poll");
          }
        } else if (data.boards && typeof data.boards === "object") {
          Object.entries(data.boards).forEach(([bid, st]) => {
            if (!st) return;
            const sig = this._gameSig(st);
            if (sig !== this._lastPolledGameSigs[bid]) {
              this._lastPolledGameSigs[bid] = sig;
              this.handleIncoming({ type: "GAME_STATE", boardId: bid, payload: st }, "poll");
            }
          });
        }
      } catch (e) {}
    };
    setTimeout(poll, 500);
    this._pollTimer = setInterval(poll, 2000);
  }

  startEventSource() {
    if (this.eventSource) {
      try { this.eventSource.close(); } catch (e) {}
      this.eventSource = null;
    }
    try {
      const url = this._buildEventsUrl();
      const es = new EventSource(url);
      es.onmessage = (e) => {
        if (!e.data) return;
        try {
          const msg = JSON.parse(e.data);
          this.handleIncoming(msg, "sse");
        } catch (err) {}
      };
      es.onopen = () => {
        this.serverAvailable = true;
        if (this._pendingRequest) {
          this._pendingRequest = false;
          this.request(this.boardId);
        }
        if (this.isHost) {
          if (this.openListeners.length > 0) {
            this.openListeners.forEach(fn => {
              try { fn(); } catch (e) {}
            });
          } else if (this.latest) {
            this.broadcast(this.latest);
          }
        }
      };
      es.onerror = () => {
        if (es.readyState === EventSource.CLOSED) {
          this.serverAvailable = false;
        }
      };
      this.eventSource = es;
    } catch (e) {}
  }

  _rememberMsgId(id) {
    this.seenMsgIds.add(id);
    if (this.seenMsgIds.size > 300) {
      const oldest = this.seenMsgIds.values().next().value;
      this.seenMsgIds.delete(oldest);
    }
  }

  handleIncoming(msg, source) {
    if (!msg || typeof msg !== "object") return;

    if (msg.type === "HOST_HELLO" || msg.type === "HOST_CONFLICT") {
      if (this.isHost && msg.tabId && msg.tabId !== this.tabId) {
        if (msg.type === "HOST_HELLO" && this.bc) {
          try { this.bc.postMessage({ type: "HOST_CONFLICT", tabId: this.tabId }); } catch (e) {}
        }
        this.hostConflictListeners.forEach(fn => {
          try { fn(msg.tabId); } catch (e) {}
        });
      }
      return;
    }

    // Deduplicate messages across dual transports
    if (msg.id) {
      if (this.seenMsgIds.has(msg.id)) return;
      this._rememberMsgId(msg.id);
    }

    if (msg.type === "REQUEST_STATE") {
      if (this.isHost) {
        if (this.requestListeners.length > 0) {
          const reqBid = msg.boardId ? String(msg.boardId) : null;
          this.requestListeners.forEach(fn => {
            try { fn(reqBid); } catch (e) {}
          });
        } else if (this.latest) {
          this.broadcast(this.latest);
        }
      }
    } else if (msg.type === "BOARD_CONFIG") {
      if (this.isHost) return;
      if (source !== "poll") this._lastPolledBoardConfigSig = JSON.stringify(msg.payload);
      this.latestBoardConfig = msg.payload;
      this.boardConfigListeners.forEach(fn => {
        try { fn(msg.payload); } catch (e) {}
      });
    } else if (msg.type === "TOURNAMENT_STATE") {
      if (this.isHost) return;
      if (source !== "poll") this._lastPolledTourneySig = JSON.stringify(msg.payload);
      this.latestTournament = msg.payload;
      this.tournamentListeners.forEach(fn => {
        try { fn(msg.payload); } catch (e) {}
      });
    } else if (msg.type === "GAME_STATE") {
      if (this.isHost) return;
      const payload = msg.payload;
      const bid = String(msg.boardId || (payload && payload.boardId) || "1");
      if (payload && typeof payload === "object") {
        payload.boardId = bid;
      }
      if (source !== "poll") this._lastPolledGameSigs[bid] = this._gameSig(payload);
      this.latestByBoard[bid] = payload;
      this.allBoardsListeners.forEach(fn => {
        try { fn(payload, bid); } catch (e) {}
      });
      if (this.mode === "overview" || (this.mode === "board" && this.boardId === bid)) {
        this.latest = payload;
        this.stateListeners.forEach(fn => {
          try { fn(payload); } catch (e) {}
        });
      }
    } else if (msg.type === "REMOTE_ACTION") {
      if (this.isHost) {
        const bid = String(msg.boardId || (msg.payload && msg.payload.boardId) || "1");
        const payload = msg.payload && typeof msg.payload === "object"
          ? { ...msg.payload, boardId: bid }
          : msg.payload;
        this.actionListeners.forEach(fn => {
          try { fn(payload); } catch (e) {}
        });
      }
    } else if (msg.type === "CAMERA_STATE") {
      const payload = msg.payload;
      const bid = String(msg.boardId || (payload && payload.boardId) || "1");
      if (payload && typeof payload === "object") {
        payload.boardId = bid;
      }
      if (source !== "poll") {
        this._lastPolledCamSigs[bid] = (payload && payload.reset) ? "" : JSON.stringify(payload);
      }
      if (this.isHost || (this.mode === "board" && this.boardId === bid)) {
        this.cameraListeners.forEach(fn => {
          try { fn(payload); } catch (e) {}
        });
      }
    }
  }

  _postToNetwork(msg) {
    if (!this.serverAvailable) return;

    try {
      const url = (this.serverBase || "") + "/api/message";
      fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(msg)
      }).catch(() => {});
    } catch (e) {}
  }

  _send(type, payload, prefix, boardId = undefined) {
    const msgId = `${prefix}_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    this._rememberMsgId(msgId);
    const msg = payload !== undefined ? { id: msgId, type, payload } : { id: msgId, type };
    if (boardId !== undefined && boardId !== null) {
      msg.boardId = String(boardId);
    }
    if (this.bc) {
      try { this.bc.postMessage(msg); } catch (e) {}
    }
    if (type === "REQUEST_STATE" && !this.serverAvailable) {
      this._pendingRequest = true;
    } else {
      this._postToNetwork(msg);
    }
  }

  broadcast(state, boardId = undefined) {
    const bid = String(boardId || (state && state.boardId) || "1");
    const out = (state && typeof state === "object") ? { ...state, boardId: bid } : state;
    this.latest = out;
    this.latestByBoard[bid] = out;
    this._send("GAME_STATE", out, "st", bid);
  }

  broadcastTournament(tournamentState) {
    this.latestTournament = tournamentState;
    this._send("TOURNAMENT_STATE", tournamentState, "tr");
  }

  broadcastBoardConfig(config) {
    this.latestBoardConfig = config;
    this._send("BOARD_CONFIG", config, "bc");
  }

  sendAction(action, boardId = undefined) {
    const bid = String(boardId || (action && action.boardId) || this.boardId || "1");
    const out = (action && typeof action === "object") ? { ...action, boardId: bid } : action;
    this._send("REMOTE_ACTION", out, "ac", bid);
  }

  sendCamera(payload, boardId = undefined) {
    const bid = String(boardId || (payload && payload.boardId) || this.boardId || "1");
    const out = (payload && typeof payload === "object") ? { ...payload, boardId: bid } : payload;
    this._send("CAMERA_STATE", out, "cs", bid);
  }

  request(boardId = undefined) {
    const bid = boardId !== undefined ? boardId : this.boardId;
    this._send("REQUEST_STATE", undefined, "rq", bid || undefined);
  }

  onState(fn) {
    if (typeof fn === "function") this.stateListeners.push(fn);
  }

  onAllBoards(fn) {
    if (typeof fn === "function") this.allBoardsListeners.push(fn);
  }

  onAction(fn) {
    if (typeof fn === "function") this.actionListeners.push(fn);
  }

  onCamera(fn) {
    if (typeof fn === "function") this.cameraListeners.push(fn);
  }

  onTournamentState(fn) {
    if (typeof fn === "function") this.tournamentListeners.push(fn);
  }

  onBoardConfig(fn) {
    if (typeof fn === "function") this.boardConfigListeners.push(fn);
  }

  onRequest(fn) {
    if (typeof fn === "function") this.requestListeners.push(fn);
  }

  onOpen(fn) {
    if (typeof fn === "function") this.openListeners.push(fn);
  }

  onHostConflict(fn) {
    if (typeof fn === "function") this.hostConflictListeners.push(fn);
  }
}

window.SyncHub = SyncHub;
