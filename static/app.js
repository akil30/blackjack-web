(() => {
  const SUIT_SYMBOLS = { SPADES: "♠", CLUBS: "♣", HEARTS: "♥", DIAMONDS: "♦" };
  const SUIT_NAMES = { SPADES: "Spades", CLUBS: "Clubs", HEARTS: "Hearts", DIAMONDS: "Diamonds" };
  const TEAM_LABELS = { 0: "BLUE", 1: "RED", 2: "GREEN", 3: "YELLOW", 4: "PURPLE", 5: "ORANGE" };
  const TEAM_FULL = { 0: "Team Blue", 1: "Team Red", 2: "Team Green", 3: "Team Yellow", 4: "Team Purple", 5: "Team Orange" };
  const RED_SUITS = new Set(["HEARTS", "DIAMONDS"]);
  const BLACK_SUITS = new Set(["SPADES", "CLUBS"]);
  const REACTION_EMOJIS = ["😱", "🔥", "😂", "💀", "👏", "👀"];
  const THEMES = [
    { id: "WOODEN", cls: "theme-wooden", label: "Wooden", meta: "#3A2213" },
    { id: "MINIMAL", cls: "theme-minimal", label: "Minimal", meta: "#0E1117" },
    { id: "RED", cls: "theme-red", label: "Ruby Red", meta: "#2B070E" },
    { id: "PINK", cls: "theme-pink", label: "Rose Pink", meta: "#360E24" },
    { id: "BLACK_VELVET", cls: "theme-black-velvet", label: "Black Velvet", meta: "#050507" },
  ];

  // Persistent identity for seamless iPhone/Android auto-reconnect
  let playerId = localStorage.getItem("bj_player_id");
  if (!playerId) {
    playerId = "p_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    localStorage.setItem("bj_player_id", playerId);
  }

  let token = localStorage.getItem("bj_token");
  if (!token) {
    token = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2,"0")).join("");
    localStorage.setItem("bj_token", token);
  }
  const urlParams = new URLSearchParams(window.location.search);
  const initialRoomFromUrl = (urlParams.get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);

  const state = {
    theme: localStorage.getItem("bj_theme") || "WOODEN",
    bigCards: localStorage.getItem("bj_big_cards") === "true",
    fxEnabled: localStorage.getItem("bj_fx_enabled") !== "false",
    soundEnabled: true,
    playerName: localStorage.getItem("bj_player_name") || "",
    joinCodeInput: initialRoomFromUrl,
    showRules: false,
    showReactionTray: false,
    showPowerModal: false,
    powerTargetId: null,
    powerCardId: null,
    powerSuit: null,
    lastPowerDropIdSeen: 0,
    room: null, // latest server room_state payload
    selectedIds: [],
    knockArmed: false,
    sortBySuit: false,
    showRecent: false,
    revealSpectatorCards: false,
    actionPending: false,
    activePopup: null,
    lastEventIdSeen: 0,
    toast: null,
    ws: null,
    reconnectTimer: null,
    lastRoomCode: sessionStorage.getItem("bj_last_room") || "",
    clockOffsetMs: 0,
  };

  let popupTimer = null;
  let toastTimer = null;
  let recentTimer = null;
  let pendingTimer = null;
  let lastTapId = null;
  let lastTapTime = 0;
  let wasMyTurn = false;
  let lastTickedSec = null;
  let pendingFx = null;

  function sendTurnAction(payload) {
    if (state.actionPending) return;
    state.actionPending = true;
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(() => { state.actionPending = false; }, 1800);
    send(payload);
  }

  function getThemeMeta() {
    return THEMES.find(t => t.id === state.theme) || THEMES[0];
  }

  function applyTheme() {
    const t = getThemeMeta();
    document.body.className = state.bigCards ? `${t.cls} big-cards` : t.cls;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", t.meta);
  }
  applyTheme();

  function getTensionTier(gs) {
    if (!state.fxEnabled || !gs || gs.phase !== "PLAYING" || !gs.pendingDrawCount) return 0;
    const n = gs.pendingDrawCount;
    if (n >= 14) return 4;
    if (n >= 9) return 3;
    if (n >= 5) return 2;
    return 1;
  }

  function updateTensionOverlay() {
    const el = document.getElementById("tension-overlay");
    if (!el) return;
    const gs = state.room?.inGame ? state.room.gameState : null;
    const tier = getTensionTier(gs);
    el.className = tier ? `tension-overlay tension-${tier}` : "tension-overlay";
  }

  function spawnFloatingReaction(targetPlayerId, emoji) {
    const anchor = document.querySelector(`[data-seat-id="${targetPlayerId}"]`)
      || document.querySelector(".you-tab")
      || document.body;
    const rect = anchor.getBoundingClientRect();
    const el = document.createElement("div");
    el.className = "fx-float-emoji";
    el.textContent = emoji;
    const x = Math.min(window.innerWidth - 36, Math.max(36, rect.left + rect.width / 2));
    const y = Math.min(window.innerHeight - 60, Math.max(60, rect.top + rect.height / 2));
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    document.body.appendChild(el);
    window.soundFX.playPop();
    setTimeout(() => el.remove(), 2250);
  }

  function launchConfetti() {
    if (!state.fxEnabled) return;
    const canvas = document.getElementById("confetti-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const colors = ["#FACC15", "#22C55E", "#38BDF8", "#FB7185", "#A855F7", "#FFFFFF", "#F97316"];
    const pieces = Array.from({ length: 92 }, () => ({
      x: canvas.width * (0.12 + Math.random() * 0.76),
      y: -20 - Math.random() * 140,
      vx: (Math.random() - 0.5) * 6.5,
      vy: 2.6 + Math.random() * 4.5,
      size: 6 + Math.random() * 6,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.22,
      color: colors[Math.floor(Math.random() * colors.length)],
    }));
    // Firework spark bursts (3 staggered bursts)
    const sparks = [];
    const burstCenters = [
      { cx: canvas.width * 0.28, cy: canvas.height * 0.28, delay: 80 },
      { cx: canvas.width * 0.72, cy: canvas.height * 0.24, delay: 380 },
      { cx: canvas.width * 0.5, cy: canvas.height * 0.2, delay: 720 },
    ];
    for (const b of burstCenters) {
      const col = colors[Math.floor(Math.random() * colors.length)];
      for (let i = 0; i < 24; i++) {
        const ang = (Math.PI * 2 * i) / 24 + (Math.random() - 0.5) * 0.15;
        const spd = 2.4 + Math.random() * 3.8;
        sparks.push({
          x: b.cx, y: b.cy,
          vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd,
          delay: b.delay, life: 950 + Math.random() * 300,
          color: i % 3 === 0 ? "#FACC15" : col,
        });
      }
    }
    const start = performance.now();
    function step(now) {
      const elapsed = now - start;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const alpha = elapsed > 2300 ? Math.max(0, 1 - (elapsed - 2300) / 800) : 1;
      ctx.globalAlpha = alpha;
      for (const p of pieces) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.08;
        p.rot += p.vrot;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
        ctx.restore();
      }
      for (const s of sparks) {
        const age = elapsed - s.delay;
        if (age < 0 || age > s.life) continue;
        s.x += s.vx;
        s.y += s.vy;
        s.vy += 0.05;
        s.vx *= 0.985;
        ctx.globalAlpha = Math.max(0, 1 - age / s.life);
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (elapsed < 3100) requestAnimationFrame(step);
      else ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    requestAnimationFrame(step);
  }

  function spawnSkipSeatBadge(targetPlayerId) {
    const anchor = document.querySelector(`[data-seat-id="${targetPlayerId}"]`);
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const el = document.createElement("div");
    el.className = "fx-skip-badge";
    el.textContent = "⊘ SKIP!";
    el.style.left = `${Math.min(window.innerWidth - 48, Math.max(48, rect.left + rect.width / 2))}px`;
    el.style.top = `${Math.min(window.innerHeight - 60, Math.max(54, rect.top + rect.height / 2))}px`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1350);
  }

  function runPendingFx() {
    if (!pendingFx) return;
    const fx = pendingFx;
    pendingFx = null;
    if (!state.fxEnabled) return;

    const tableRoot = document.querySelector(".table-root");
    const ringWrap = document.querySelector(".center-ring-wrap");
    const ringSvg = document.querySelector(".ring-svg");

    if (fx.shake && tableRoot) {
      const cls = fx.shake === "heavy" ? "fx-shake-heavy" : "fx-shake-light";
      tableRoot.classList.remove("fx-shake-light", "fx-shake-heavy");
      void tableRoot.offsetWidth;
      tableRoot.classList.add(cls);
      setTimeout(() => tableRoot.classList.remove(cls), 440);
    }
    if (fx.shockwave && ringWrap) {
      const wave = document.createElement("div");
      wave.className = `fx-shockwave ${fx.shockwave}`;
      ringWrap.appendChild(wave);
      setTimeout(() => wave.remove(), 720);
    }
    if (fx.cancelSweep) {
      const sw = document.createElement("div");
      sw.className = "fx-cancel-sweep";
      document.body.appendChild(sw);
      setTimeout(() => sw.remove(), 760);
    }
    if (fx.suitBurst && ringWrap) {
      const sb = document.createElement("div");
      sb.className = "fx-suit-burst";
      sb.textContent = SUIT_SYMBOLS[fx.suitBurst] || "";
      sb.style.color = RED_SUITS.has(fx.suitBurst) ? "#FB7185" : "#F8FAFC";
      ringWrap.appendChild(sb);
      setTimeout(() => sb.remove(), 1100);
    }
    if (fx.comboCount && fx.comboCount >= 2) {
      const cb = document.createElement("div");
      cb.className = "fx-combo-burst";
      cb.textContent = `COMBO ×${fx.comboCount}!`;
      document.body.appendChild(cb);
      setTimeout(() => cb.remove(), 980);
    }
    if (fx.skipSeatId) {
      spawnSkipSeatBadge(fx.skipSeatId);
    }
    if (fx.reverseSpin && ringSvg) {
      ringSvg.classList.remove("fx-reverse-spin");
      void ringSvg.offsetWidth;
      ringSvg.classList.add("fx-reverse-spin");
      setTimeout(() => ringSvg.classList.remove("fx-reverse-spin"), 600);
    }
    if (fx.slideFrom) {
      const discardCard = document.querySelector("#pile-discard .card");
      if (discardCard) {
        const cls = `slide-from-${fx.slideFrom}`;
        discardCard.classList.add(cls);
        setTimeout(() => discardCard.classList.remove(cls), 300);
      }
    }
    if (fx.confetti) {
      launchConfetti();
    }
  }

  function getTurnSecondsLeft() {
    const room = state.room;
    if (!room || !room.inGame || !room.turnDeadlineMs) return null;
    const nowSynced = Date.now() + state.clockOffsetMs;
    return Math.max(0, Math.ceil((room.turnDeadlineMs - Math.max(nowSynced, room.gameState?.scene?.end || 0)) / 1000));
  }

  function formatTimerLabel(secs) {
    const gs = state.room?.gameState;
    if (!gs || gs.phase !== "PLAYING") return `⏱ ${secs}s`;
    const cur = gs.players[gs.currentPlayerIndex];
    if (!cur || cur.id === state.room.viewerId) return `⏱ ${secs}s`;
    return `⏱ ${cur.name} · ${secs}s`;
  }

  function updateTimerBadge() {
    const xrayEl = document.getElementById("xray-bar");
    const gsX = state.room?.gameState;
    if (xrayEl) {
      if (gsX && gsX.isXrayActive && gsX.xrayExpiresMs) {
        const rem = Math.max(0, Math.ceil((gsX.xrayExpiresMs - (Date.now() + state.clockOffsetMs)) / 1000));
        xrayEl.textContent = `👁 X-RAY VISION — ${rem}s`;
        xrayEl.style.display = "block";
      } else {
        xrayEl.style.display = "none";
      }
    }

    const el = document.getElementById("turn-timer");
    if (!el) return;
    const secs = getTurnSecondsLeft();
    if (secs === null) {
      el.style.display = "none";
      return;
    }
    el.style.display = "inline-flex";
    el.textContent = formatTimerLabel(secs);
    el.className = secs <= 3 ? "timer-pill urgent" : secs <= 5 ? "timer-pill warn" : "timer-pill";

    const gs = state.room?.gameState;
    const myTurnNow = gs && gs.phase === "PLAYING" && gs.players[gs.currentPlayerIndex]?.id === state.room.viewerId;
    if (myTurnNow && secs > 0 && secs <= 5 && secs !== lastTickedSec) {
      lastTickedSec = secs;
      window.soundFX.playTick();
    } else if (secs > 5 || !myTurnNow) {
      lastTickedSec = null;
    }
  }
  setInterval(updateTimerBadge, 250);

  function showToast(msg) {
    state.toast = msg;
    render();
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { state.toast = null; render(); }, 2400);
  }

  function isBlackJack(c) { return c.rank === "J" && BLACK_SUITS.has(c.suit); }
  function isRedJack(c) { return c.rank === "J" && RED_SUITS.has(c.suit); }
  function isTwoOrJack(c) { return c.rank === "2" || c.rank === "J"; }

  function canChainCards(cards) {
    if (!cards.length) return false;
    for (let i = 1; i < cards.length; i++) {
      const c = cards[i], prev = cards[i - 1];
      const bothTJ = isTwoOrJack(c) && isTwoOrJack(prev);
      const sameRank = c.rank === prev.rank;
      const kingCover = prev.rank === "K" && (c.suit === prev.suit || c.rank === "A");
      if (!bothTJ && !sameRank && !kingCover) return false;
    }
    return true;
  }

  function canWinInOneTurn(hand) {
    if (!hand.length) return false;
    if (hand.every(isTwoOrJack)) return true;
    const ranks = new Set(hand.map(c => c.rank));
    if (ranks.size === 1) return !ranks.has("K");
    const kings = hand.filter(c => c.rank === "K");
    const nonKings = hand.filter(c => c.rank !== "K");
    if (kings.length && nonKings.length) {
      const kSuits = new Set(kings.map(c => c.suit));
      const oneGroup = new Set(nonKings.map(c => c.rank)).size === 1 || nonKings.every(isTwoOrJack);
      if (oneGroup) return nonKings.some(c => kSuits.has(c.suit));
    }
    return false;
  }

  let heartbeatTimer = null;
  let pongTimeout = null;

  function stopHeartbeat() {
    clearInterval(heartbeatTimer);
    clearTimeout(pongTimeout);
    heartbeatTimer = null;
    pongTimeout = null;
  }

  function startHeartbeat(ws) {
    stopHeartbeat();
    heartbeatTimer = setInterval(() => {
      if (state.ws !== ws || ws.readyState !== WebSocket.OPEN) {
        stopHeartbeat();
        return;
      }
      try {
        ws.send(JSON.stringify({ type: "ping" }));
        clearTimeout(pongTimeout);
        pongTimeout = setTimeout(() => {
          // Half-open zombie socket detected -> force clean reconnect!
          if (state.ws === ws) {
            try { ws.close(); } catch {}
          }
        }, 5500);
      } catch {
        try { ws.close(); } catch {}
      }
    }, 15000);
  }

  function connectWS(onOpenCallback) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      if (onOpenCallback) onOpenCallback();
      return;
    }
    if (state.ws && state.ws.readyState === WebSocket.CONNECTING) {
      if (onOpenCallback) {
        state.ws.addEventListener("open", onOpenCallback, { once: true });
      }
      return;
    }
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${location.host}/ws`);
    state.ws = ws;

    ws.onopen = () => {
      if (state.ws !== ws) {
        try { ws.close(); } catch {}
        return;
      }
      startHeartbeat(ws);
      if (onOpenCallback) onOpenCallback();
      else if (state.lastRoomCode) {
        send({ type: "join_room", roomCode: state.lastRoomCode, watch: sessionStorage.getItem("bj_watch")==="1", playerId, name: state.playerName || "Player" });
      }
    };

    ws.onmessage = (ev) => {
      if (state.ws !== ws) return;
      const data = JSON.parse(ev.data);
      if(data.type==="exhibition"){
        if(state.room?.lab){
          state.room.lab=data.lab
          labUI.live(data.lab,data.history)
        }
        return
      }
      if(data.type==="arcade_ping"){ws.send(JSON.stringify({type:"arcade",op:"pong",tag:data.tag}));return}
      if(data.type==="arcade"){if(state.room&&!state.room.inGame){state.room.arcade=data;state.clockOffsetMs=data.now-Date.now();updateArcade()}return}
      if(data.type==="arcade_note"){if(!arcFrame)showToast(data.message);arcFrame?.contentWindow?.arcNote?.(data.message);return}
      if(data.type==="arcade_stats"){arcFrame?.contentWindow?.arcRecords?.(data);return}
      if(data.type==="rejected"){
        clearTimeout(pendingTimer);state.actionPending=false
        state.selectedIds=[];state.knockArmed=false
        showToast(data.penalty?"Invalid play · penalty applied":"Invalid play")
        if(state.fxEnabled)cinema.rejected(data.cards)
        return
      }
      if (data.type === "removed") {
        resetRoom();
        if (data.kicked) showToast("The host removed you from this room.");
        return;
      }
      if (data.type === "pong") {
        clearTimeout(pongTimeout);
        return;
      }
      if (data.type === "error") {
        arcFrame?.contentWindow?.arcNote?.(data.message);
        if (state.lastRoomCode && !state.room) resetRoom();
        showToast(data.message);
        return;
      }
      if (data.type === "reaction") {
        spawnFloatingReaction(data.playerId, data.emoji);
        return;
      }
      if(data.type==="screen_request"){arenaUI.request(data.pin);return}
      if (data.type === "team_view") {
        const gs = state.room?.gameState;
        if (gs && gs.turnNumber === data.turn && gs.eventCounter === data.event) {
          gs.teamView = data.view;
          paintTeamView();
        }
        return;
      }
      if (data.type === "room_state") {
        const prevRoom = state.room;
        state.room = data;
        labUI.sync(data);
        arenaUI.update(data,prevRoom);
        sessionStorage.setItem("bj_watch", data.watching ? "1" : "0");
        if (prevRoom && data.hostId && prevRoom.hostId !== data.hostId) {
          const host = data.seats.find(p => p.id === data.hostId);
          if (host) showToast(host.name + " is now the host");
        }
        if (data.serverNowMs) {
          state.clockOffsetMs = data.serverNowMs - Date.now();
        }
        state.actionPending = false;
        clearTimeout(pendingTimer);
        state.lastRoomCode = data.roomCode;
        sessionStorage.setItem("bj_last_room", data.roomCode);

        const gs = data.gameState;
        if (!gs) {
          state.lanes=false;
          state.seeRunner=false;
          state.lastEventIdSeen=0;
        }
        if (gs?.config.matchFormat==="RELAY" && !prevRoom?.gameState) {
          const self=gs.players.find(p=>p.id===data.viewerId);
          if(self?.leg===2 && self.relayStatus==="waiting") showToast("Get ready, you’re next!");
        }
        if (gs?.lastEvent?.type==="BATON" && gs.lastEvent.id!==prevRoom?.gameState?.lastEvent?.id) {
          const incoming=gs.players.find(p=>p.id===gs.lastEvent.incomingId);
          const self=gs.players.find(p=>p.id===data.viewerId);
          if (self && incoming && self.teamId===incoming.teamId) {
            if(self.id===incoming.id) {
              state.lanes=false;
              window.soundFX.playTurnAlert();
              navigator.vibrate?.([60,40,60]);
            } else if(self.leg===incoming.leg+1) showToast("Get ready, you’re next!");
          }
        }
        if(gs && prevRoom?.gameState && gs.roundNumber===prevRoom.gameState.roundNumber && gs.config.deckCount>prevRoom.gameState.config.deckCount){
          showToast("Extra deck added · "+gs.config.deckCount+" decks now in play")
        }
        if (gs && gs.lastPowerDrop && gs.lastPowerDrop.id > state.lastPowerDropIdSeen) {
          state.lastPowerDropIdSeen = gs.lastPowerDrop.id;
          window.soundFX.playPower();
          const dropMsg = gs.lastPowerDrop.playerId === data.viewerId
            ? "⚡ You received a SECRET POWER!"
            : `⚡ ${gs.lastPowerDrop.playerName} got a secret power!`;
          showToast(dropMsg);
        }
        if (gs && gs.lastEvent && gs.lastEvent.id > state.lastEventIdSeen) {
          state.lastEventIdSeen = gs.lastEvent.id;
          const ev = gs.lastEvent;
          const effect=ev.effect || ev.type;
          if(ev.type!=="KNOCKING" || !state.fxEnabled)window.soundFX.playForPopup(effect, gs.pendingDrawCount || 0);
          if (ev.type !== "INFO") {
            state.activePopup = ev;
            clearTimeout(popupTimer);
            popupTimer = setTimeout(() => { state.activePopup = null; render(); }, 1950);
          }
          // Determine directional slide-in origin from lastActorId
          let slideFrom = null;
          if (gs.lastActionKind === "PLAY" && gs.lastActorId) {
            const vIdx = gs.players.findIndex(p => p.id === data.viewerId);
            const bIdx = vIdx >= 0 ? vIdx : 0;
            const totalP = gs.players.length;
            const aIdx = gs.players.findIndex(p => p.id === gs.lastActorId);
            if (aIdx === bIdx) slideFrom = "bottom";
            else if (aIdx >= 0) {
              const rel = (aIdx - bIdx + totalP) % totalP;
              if (totalP === 2) slideFrom = "top";
              else if (rel === 1 || (totalP >= 7 && rel === 2) || (totalP >= 11 && rel === 3)) slideFrom = "left";
              else if (rel === totalP - 1 || (totalP >= 8 && rel === totalP-2) || (totalP >= 12 && rel === totalP-3)) slideFrom = "right";
              else slideFrom = "top";
            }
          }
          // Queue dramatic client-side FX (runs cleanly after render)
          if (state.fxEnabled) {
            const fx = {};

            if (gs.lastActionKind === "PLAY" && (gs.lastPlayCount || 0) >= 2 && ev.type !== "WIN") {
              fx.comboCount = gs.lastPlayCount;
              window.soundFX.playCombo();
              if (navigator.vibrate) navigator.vibrate(22);
            }
            if (effect === "PICK_UP_STACK") {
              const stack = gs.pendingDrawCount || 0;
              if (stack >= 9) {
                fx.shake = "heavy";
                if (navigator.vibrate) navigator.vibrate([45, 30, 55]);
              } else if (stack >= 5) {
                fx.shake = "light";
                if (navigator.vibrate) navigator.vibrate(30);
              }
            } else if (effect === "CANCELLED") {
              fx.shockwave = "emerald";
              fx.cancelSweep = true;
              if (navigator.vibrate) navigator.vibrate([20, 40, 20]);
            } else if (ev.type === "SHIELD_BLOCK" || ev.type === "POWER_SHIELD") {
              fx.shockwave = "sky";
              if (navigator.vibrate) navigator.vibrate([25, 35, 25]);
            } else if (ev.type === "MIRROR_BOUNCE" || ev.type === "POWER_USED" || ev.type === "POWER_XRAY" || ev.type === "POWER_FREEZE") {
              fx.shockwave = "violet";
              if (navigator.vibrate) navigator.vibrate([20, 30, 20]);
            } else if (ev.type === "MISS_A_GO") {
              const targetP = gs.players[gs.currentPlayerIndex];
              if (targetP) fx.skipSeatId = targetP.id;
            } else if (ev.type === "KNOCKING") {
              fx.shockwave = "gold";
              if (navigator.vibrate) navigator.vibrate([30, 40, 30]);
            } else if (ev.type === "REVERSE") {
              fx.shockwave = "violet";
              fx.reverseSpin = true;
            } else if (ev.type === "SUIT_CHANGE") {
              fx.shockwave = RED_SUITS.has(gs.activeSuit) ? "red-suit" : "sky";
              fx.suitBurst = gs.activeSuit;
            } else if (ev.type === "COVER_KING") {
              fx.shockwave = "gold";
            } else if (ev.type === "WIN") {
              fx.confetti = true;
              if (navigator.vibrate) navigator.vibrate([40, 40, 80]);
            }
            if (Object.keys(fx).length) pendingFx = fx;
          }
        }

        if (gs?.scene && gs.scene.end > data.serverNowMs && (state.fxEnabled || gs.scene.kind !== "win")) {
          clearTimeout(popupTimer);
          state.activePopup = null;
          pendingFx = null;
        }
        // Turn-Alert Chime & Gentle Buzz when it becomes YOUR turn
        const isMyTurnNow = Boolean(
          data.inGame && gs && gs.phase === "PLAYING" &&
          gs.players[gs.currentPlayerIndex]?.id === data.viewerId
        );
        if (isMyTurnNow && !wasMyTurn) {
          window.soundFX.playTurnAlert();
          if (navigator.vibrate) navigator.vibrate([25, 45, 25]);
        }
        wasMyTurn = isMyTurnNow;

        // Clear selection when turn or hand changes significantly
        if (!gs || prevRoom?.gameState?.eventCounter !== gs.eventCounter || prevRoom?.gameState?.turnNumber !== gs.turnNumber) {
          state.selectedIds = [];
          state.knockArmed = false;
        }
        if (!gs || !gs.canSpectateCards) {
          state.revealSpectatorCards = false;
        }
        if (data.hasReactedThisRound) {
          state.showReactionTray = false;
        }
        if(!gs||gs.phase!==prevRoom?.gameState?.phase||gs.roundNumber!==prevRoom?.gameState?.roundNumber)cinema.end()
        const origins=new Map()
        if(state.fxEnabled&&gs?.lastActionKind==='PLAY'&&gs.lastActorId===data.viewerId){
          document.querySelectorAll('[data-card-id]').forEach(el=>origins.set(el.dataset.cardId,cinema.point(el)))
        }
        render();
        if(state.fxEnabled)cinema.live(prevRoom?.gameState,gs,data.viewerId,origins,renderCardHTML)
      }
    };

    ws.onclose = () => {
      if (state.ws === ws) {
        stopHeartbeat();
        state.ws = null;
        if (state.lastRoomCode) {
          clearTimeout(state.reconnectTimer);
          state.reconnectTimer = setTimeout(() => connectWS(), 1200);
        }
      }
    };
  }

  // Instantly resync when returning from WhatsApp/Messages or unlocking phone!
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.lastRoomCode) {
      if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
        connectWS();
      } else {
        try {
          state.ws.send(JSON.stringify({ type: "ping" }));
          clearTimeout(pongTimeout);
          pongTimeout = setTimeout(() => {
            try { state.ws?.close(); } catch {}
          }, 3500);
        } catch {
          connectWS();
        }
      }
    }
  });

  window.addEventListener("online", () => {
    if (state.lastRoomCode && (!state.ws || state.ws.readyState !== WebSocket.OPEN)) {
      connectWS();
    }
  });

  function resetRoom() {
    cinema.end()
    labUI.sync(null);
    state.room = null;
    window.announcer?.clear();
    arenaUI.close();
    state.lastRoomCode = "";
    state.showRoom = state.showPowerModal = state.showRecent = false;
    state.selectedIds = [];
    state.lastPowerDropIdSeen = 0;
    state.activePopup = null;
    sessionStorage.removeItem("bj_last_room");
    sessionStorage.removeItem("bj_watch");
    clearTimeout(state.reconnectTimer);
    stopHeartbeat();
    state.ws?.close(1000,"Leaving room");
    state.ws = null;
    render();
  }

  function send(payload) {
    if (["create_room","join_room"].includes(payload.type)) payload.token = token;
    window.soundFX.unlock();
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify(payload));
    } else {
      connectWS(() => state.ws.send(JSON.stringify(payload)));
    }
  }

  const arenaUI=initArena(state,send,render,escapeHtml,showToast);
  // Auto-reconnect if page refreshed mid-room
  if (state.lastRoomCode && (!initialRoomFromUrl || state.lastRoomCode === initialRoomFromUrl)) {
    connectWS();
  }

  function buildCourtSVG(card) {
    const isRed = RED_SUITS.has(card.suit);
    const robe1 = isRed ? "#9B1C2E" : "#1B365D";
    const robe2 = isRed ? "#1F3A5F" : "#8C1D2C";
    const jewel = isRed ? "#D62828" : "#1B365D";
    let headgear = "";
    if (card.rank === "K") {
      headgear = `
        <path d="M25,44 Q40,56 55,44 Q40,48 25,44 Z" fill="#5C4033"/>
        <path d="M22,26 L21,14 L32,20 L40,10 L48,20 L59,14 L58,26 Z" fill="#D4A024" stroke="#7A560B" stroke-width="1.3"/>
        <circle cx="40" cy="20" r="3" fill="${jewel}"/>
        <line x1="65" y1="26" x2="65" y2="66" stroke="#D4A024" stroke-width="2.5"/>
        <line x1="59" y1="56" x2="71" y2="56" stroke="#D4A024" stroke-width="2.5"/>
      `;
    } else if (card.rank === "Q") {
      headgear = `
        <path d="M24,26 L23,16 L33,21 L40,12 L47,21 L57,16 L56,26 Z" fill="#D4A024" stroke="#7A560B" stroke-width="1.2"/>
        <circle cx="40" cy="20" r="2.8" fill="#E11D48"/>
        <circle cx="17" cy="64" r="5" fill="#E11D48"/><circle cx="17" cy="64" r="2" fill="#D4A024"/>
      `;
    } else {
      headgear = `
        <path d="M20,28 Q34,12 58,24 L54,29 Z" fill="${robe1}" stroke="#D4A024" stroke-width="1.4"/>
        <path d="M50,22 Q66,10 62,27" fill="none" stroke="#D4A024" stroke-width="2.4"/>
        <line x1="15" y1="22" x2="15" y2="74" stroke="#D4A024" stroke-width="2.2"/>
      `;
    }
    return `
      <svg class="card-court-svg" viewBox="0 0 80 96">
        <rect x="6" y="6" width="68" height="84" rx="4" fill="#F6ECD3" stroke="#D4A024" stroke-width="2"/>
        <path d="M8,89 L18,54 Q40,48 62,54 L72,89 Z" fill="${robe1}"/>
        <path d="M24,54 L38,54 L60,89 L42,89 Z" fill="${robe2}" stroke="#D4A024" stroke-width="1.3"/>
        <circle cx="40" cy="59" r="5" fill="#D4A024"/>
        <circle cx="40" cy="39" r="15" fill="#5C4033"/>
        <circle cx="40" cy="37" r="13" fill="#F3D5B5" stroke="rgba(92,64,51,0.35)" stroke-width="1"/>
        <circle cx="35" cy="35" r="1.6" fill="#1E1E1E"/>
        <circle cx="45" cy="35" r="1.6" fill="#1E1E1E"/>
        ${headgear}
      </svg>
    `;
  }

  function renderCardHTML(card, opts = {}) {
    const isRed = RED_SUITS.has(card.suit);
    const sym = SUIT_SYMBOLS[card.suit];
    const classes = ["card", isRed ? "red" : "black"];
    if (opts.pile) classes.push("pile-card");
    if (opts.playable) classes.push("playable");
    if (opts.selected) classes.push("selected");
    if (opts.dimmed) classes.push("dimmed");

    let badge = "";
    if (!opts.pile) {
      let bTxt = null, bCol = "#1E293B";
      if (card.rank === "2") { bTxt = "+2"; bCol = "#E11D48"; }
      else if (isBlackJack(card)) { bTxt = "+5"; bCol = "#E11D48"; }
      else if (isRedJack(card)) { bTxt = "✕"; bCol = "#16A34A"; }
      else if (card.rank === "8") { bTxt = "⊘"; bCol = "#D97706"; }
      else if (card.rank === "Q") { bTxt = "⇄"; }
      else if (card.rank === "K") { bTxt = "♛"; }
      else if (card.rank === "A") { bTxt = "★"; }
      if (bTxt) badge = `<span class="card-badge" style="background:${bCol}">${bTxt}</span>`;
    }

    // Bold clean typography for ALL cards including K, Q, J for maximum legibility
    const center = card.rank === "A"
      ? `<div class="ace-suit">${sym}</div>`
      : `<div class="big-num">${card.rank}</div><div class="big-suit">${sym}</div>`;

    const orderBadge = opts.order ? `<div class="card-order">${opts.order}</div>` : "";
    const style = opts.style ? `style="${opts.style}"` : "";
    const dataAttr = opts.cardId ? `data-card-id="${card.id}" data-index="${opts.index}"` : "";

    return `
      <div class="${classes.join(" ")}" ${style} ${dataAttr}>
        <div class="card-corner tl"><span class="rk">${card.rank}</span><span class="st">${sym}</span></div>
        <div class="card-center">${center}</div>
        <div class="card-corner br"><span class="rk">${card.rank}</span><span class="st">${sym}</span></div>
        ${badge}
        ${orderBadge}
      </div>
    `;
  }

  function renderRingSVG(direction) {
    const cw = direction > 0;
    const angles = [215, 305, 35, 125];
    const cx = 115, cy = 115, r = 86, ar = 100;
    const arcs = angles.map(startDeg => {
      const sweep = 24;
      const a1 = (startDeg * Math.PI) / 180;
      const a2 = ((startDeg + sweep) * Math.PI) / 180;
      const x1 = cx + ar * Math.cos(a1), y1 = cy + ar * Math.sin(a1);
      const x2 = cx + ar * Math.cos(a2), y2 = cy + ar * Math.sin(a2);
      const tipAngle = cw ? a2 : a1;
      const tx = cw ? x2 : x1, ty = cw ? y2 : y1;
      const tan = tipAngle + (cw ? Math.PI / 2 : -Math.PI / 2);
      const h = 9;
      const w1x = tx + h * Math.cos(tan + 2.55), w1y = ty + h * Math.sin(tan + 2.55);
      const w2x = tx + h * Math.cos(tan - 2.55), w2y = ty + h * Math.sin(tan - 2.55);
      return `
        <path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${ar} ${ar} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}" fill="none" stroke="var(--arrow-col)" stroke-width="4.5" stroke-linecap="round"/>
        <polygon points="${tx.toFixed(1)},${ty.toFixed(1)} ${w1x.toFixed(1)},${w1y.toFixed(1)} ${w2x.toFixed(1)},${w2y.toFixed(1)}" fill="var(--arrow-col)"/>
      `;
    }).join("");
    return `
      <svg class="ring-svg" viewBox="0 0 230 230">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="var(--ring-fill)" stroke="var(--ring-stroke)" stroke-width="3.5"/>
        ${arcs}
      </svg>
    `;
  }

  function renderHome() {
    const t = getThemeMeta();
    return `
      <div class="screen-scroll">
        <div class="top-bar">
          <button class="pill-btn" id="btn-theme">🎨 ${t.label}</button>
          <div class="row">
            <button class="pill-btn" id="btn-big-cards" style="${state.bigCards ? "background:var(--accent);color:#0F172A;" : ""}">A+ ${state.bigCards ? "Big" : "Normal"}</button>
            <button class="pill-btn" id="btn-fx" style="${state.fxEnabled ? "background:var(--accent);color:#0F172A;" : ""}">✨ FX</button>
            <button class="circle-btn" id="btn-sound">${state.soundEnabled ? "🔊" : "🔇"}</button>
            <button class="pill-btn" id="btn-rules">❓ Rules</button>
          </div>
        </div>

        <h1 class="hero-title">BLACKJACK</h1>
        <p class="hero-sub">Play live with friends on iPhone, Android & Desktop</p>

        <div class="panel">
          ${profiles.strip()}
          <span class="section-label" ${profiles.user?"hidden":""}>Your Name</span>
          <input class="text-input" id="input-name" ${profiles.user?"hidden readonly":""} maxlength="14" placeholder="Enter your name (e.g. Sam)" value="${escapeHtml(state.playerName)}" />

          <button class="btn btn-primary btn-full" id="btn-create">▶ CREATE NEW ROOM</button>

          <div style="text-align:center;color:var(--muted);font-size:12px;font-weight:700;">— OR JOIN A FRIEND'S ROOM —</div>

          <div class="row">
            <input class="text-input" id="input-code" maxlength="6" placeholder="ROOM CODE" style="text-transform:uppercase;letter-spacing:3px;text-align:center;" value="${escapeHtml(state.joinCodeInput)}" />
            <button class="btn btn-success" id="btn-join" style="min-width:105px;">JOIN</button>
          </div>
          <button class="btn btn-ghost btn-full" id="btn-watch">WATCH GAME</button>
          <a href="/tv" class="btn btn-ghost btn-full" style="text-align:center;text-decoration:none">📺 BIG SCREEN</a>
        </div>
      </div>
    `;
  }

  function relaySetup(room, host) {
    const {teams,ready}=room.relay;
    const cfg=room.config, mode=cfg.relayOrder;
    const controls=(team,action,target,label,disabled=false)=>`<button class="pill-btn" data-order="${action}" data-team="${team}" data-target="${target}" ${disabled?"disabled":""}>${label}</button>`;
    return `<section class="relay-setup">
      <strong>🏁 Classic Relay</strong>
      <small>Seven cards each · One active runner per team · No powers</small>
      ${host ? `${teamChoice(room)}
        <span class="section-label">Running order</span>
        <div class="row">${[["random","Random"],["manual","Manual"],["team","Team Choice"]].map(([key,label])=>`<button class="chip ${mode===key?"selected":""}" data-mode="${key}">${label}</button>`).join("")}</div>
        <div class="row wrap">
          <button class="pill-btn" id="btn-shuffle-teams">Shuffle teams</button>
          ${mode==="random"?controls(0,"shuffle","","Shuffle order"):""}
          <button class="pill-btn" id="toggle-hints">Suggestions · ${cfg.suggestions?"On":"Off"}</button>
        </div>`:`<span>Running order · ${mode==="team"?"Team Choice":mode}</span>`}
      ${!teams.length?"Add players to reach 4, 6, 8, 9, 10 or 12 seats.":mode==="team"?"Captains set and confirm their own order. Other teams’ orders stay hidden until the deal.":mode==="manual"?"The host can move runners up or down.":"Shuffle order keeps everyone on their current team."}
      ${teams.map(({order,captain,confirmed},i)=>{
        const manage=mode==="manual"?host:mode==="team" && captain===room.viewerId;
        return `<div class="relay-group"><div class="row between"><span class="badge team-${i}">${TEAM_FULL[i]}</span>
        ${mode==="team"?(confirmed?"✓ Confirmed":"Waiting for captain"):""}</div>
        ${order?order.map((pid,j)=>{
          const p=room.seats.find(s=>s.id===pid);
          return `<div class="relay-line"><span>${j+1}. ${escapeHtml(p.name)} ${p.isAi?"· AI":pid===captain?"· Captain":""}</span>
            ${manage?`<div class="row">${mode==="team" && pid!==captain && !p.isAi && p.connected?controls(i,"transfer",pid,"Make captain"):""}${controls(i,"up",pid,"↑",!j)}${controls(i,"down",pid,"↓",j===order.length-1)}</div>`:""}</div>`;
        }).join(""):""}
        ${manage && mode==="team"?controls(i,"confirm","","Confirm order",confirmed):""}</div>`;
      }).join("")}
      ${host && teams.length?`<button id="relay-deal" class="btn btn-primary" ${ready?"":"disabled"}>${ready?"Start relay":"Waiting for confirmations"}</button>`:""}
    </section>`;
  }

  function raceTracker(gs) {
    const ids=[...new Set(gs.players.map(p=>p.teamId))];
    return `<div class="race-tracker">${ids.map(i=>{
      const team=gs.players.filter(p=>p.teamId===i);
      const done=team.filter(p=>p.relayStatus==="finished").length;
      return `<button class="race-progress ${gs.lastEvent?.type==="BATON" && team.some(p=>p.id===gs.lastEvent.incomingId) && state.fxEnabled?"baton-arrival":""}" data-lanes title="View running order"><span>${TEAM_LABELS[i]} ${done}/${team.length}</span>
      <div>${team.map(p=>`<i class="badge ${p.relayStatus==="finished"?"team-"+i:""}"></i>`).join("")}</div></button>`;
    }).join("")}</div>`;
  }

  function raceLineup(gs) {
    return `<div class="modal-backdrop room-menu"><div class="modal-card">
      <div class="row between"><strong>Running order</strong><button class="pill-btn" data-lanes>Close</button></div>
      ${[...new Set(gs.players.map(p=>p.teamId))].map(i=>`<span class="badge team-${i}">${TEAM_FULL[i]}</span>
      ${gs.players.filter(p=>p.teamId===i).map(p=>`<div class="relay-line"><span>${p.leg}. ${escapeHtml(p.name)}</span><b>${p.relayStatus==="active"?p.cardCount+" cards · Playing":p.relayStatus==="finished"?"✓ Finished":"Waiting"}</b></div>`).join("")}`).join("")}
      </div></div>`;
  }

  function relayPanel(gs, me, runner) {
    const waiting = me.relayStatus==="waiting";
    const upNext = waiting && me.leg===runner?.leg+1;
    const label = upNext?"You’re next":waiting?"Waiting":me.relayStatus==="finished"?"Finished":"Playing";
    return `<div class="relay-panel">
      <div class="team-strip"><strong><i class="team-dot team-${me.teamId}"></i>Leg ${me.leg} · ${label}</strong>
      ${runner && runner!==me?`<button id="see-runner" class="pill-btn">${state.seeRunner?"Hide hand":"View "+escapeHtml(runner.name)+"’s hand"}</button>`:""}
      </div>
      ${runner && runner!==me && state.seeRunner?`<div class="relay-hand">${runner.hand.map(c=>`<button data-advice="${c.id}" ${canSuggest(gs)?"":"disabled"} class="compact-chip ${RED_SUITS.has(c.suit)?"red":"black"}">${c.rank}${SUIT_SYMBOLS[c.suit]}</button>`).join("")}</div>`:""}
      <span id="team-status" aria-live="polite"></span>
    </div>`;
  }


  let arcFrame,arcCountdown,arcTimer
  function closeArc(){
    if(state.room?.arcade?.table?.practice && state.ws?.readyState===WebSocket.OPEN)send({type:"arcade",op:"leave"})
    arcFrame?.remove();arcFrame=null
    document.getElementById("app").inert=false
  }
  function openArc(){
    if(arcFrame||!state.room||state.room.inGame)return
    arcFrame=document.createElement("iframe")
    arcFrame.style.cssText="position:fixed;inset:0;z-index:130000;width:100%;height:100%;border:none;background:#24150e"
    arcFrame.title="Lobby Arcade";arcFrame.src="/static/arcade.html?v=2"
    arcFrame.onload=updateArcade
    document.body.append(arcFrame)
    document.getElementById("app").inert=true
  }
  window.arcCommand=(op,data={})=>{
    if(!state.room||state.room.inGame)return
    if(op==="close")return closeArc()
    if(op==="blackjack"){send({type:"start_game"});return}
    send({...data,type:"arcade",op})
  }
  function updateArcade(){
    const r=state.room,a=r?.arcade
    if(!a||!a.countdown){clearInterval(arcTimer);arcCountdown?.remove();arcCountdown=null}
    if(!a||r.inGame){if(arcFrame)closeArc();return}
    const btn=document.getElementById("arc-open"),info=document.getElementById("arc-info")
    if(btn)btn.onclick=openArc
    const invite=a.tables.find(t=>t.target===r.viewerId)
    const name=r.seats.find(s=>s.id===invite?.people[0])?.name
    if(info)info.textContent=invite?name+" challenged you · View invite":a.table?"Return to your arcade table":a.tables.length?a.tables.length+" active · Join or watch":"20 games · Play while you wait"
    if(a.countdown){
      if(arcFrame)closeArc()
      if(!arcCountdown){
        arcCountdown=document.createElement("div")
        arcCountdown.style.cssText="position:fixed;inset:0;z-index:140000;background:#201009f5;color:#ffda8a;display:grid;place-content:center;text-align:center;font:bold 30px Georgia"
        document.body.append(arcCountdown)
        const tick=()=>{if(arcCountdown)arcCountdown.innerHTML="Blackjack is starting<br><strong style='font-size:100px'>"+Math.max(0,Math.ceil((a.countdown-Date.now()-state.clockOffsetMs)/1000))+"</strong>"}
        tick();arcTimer=setInterval(tick,100)
      }
    }else arcFrame?.contentWindow?.arcUpdate?.({...a,now:Date.now()+state.clockOffsetMs},{seats:r.seats,me:r.viewerId,host:r.hostId,watch:r.watching,code:r.roomCode,sound:state.soundEnabled})
  }
  function formatsFor(n) {
    return [2,3,4,5,6].filter(k=>n%k===0&&n/k>=2&&n/k<=6)
  }
  function sizeFor(room) {
    const sizes=formatsFor(room.seats.length)
    return sizes.includes(room.config.teamSize)?room.config.teamSize:sizes[0]
  }
  function teamChoice(room) {
    const n=room.seats.length
    return '<div class="row wrap">'+formatsFor(n).map(k=>`<button class="chip ${sizeFor(room)===k?'selected':''}" data-size="${k}">${Array(n/k).fill(k).join('v')}</button>`).join('')+'</div>'
  }
  function deckChoice(room) {
    const n=room.seats.length,c=room.config
    const perTeam=c.matchFormat!=='RELAY'&&c.teamMode&&c.sharedHands&&sizeFor(room)
    const min=7*(perTeam?n/sizeFor(room):n)+1>52?2:1
    const effective=Math.max(min,c.deckCount||(n>=7?2:1))
    const choices=[0,1,2,3].filter(k=>!k||k>=min)
    return `<span class="section-label">Decks · ${effective} in play</span>
      <div class="row wrap">${choices.map(k=>`<button data-decks="${k}" class="chip ${(choices.includes(c.deckCount)?c.deckCount:effective)===k?'selected':''}">${k||'Auto'}</button>`).join('')}</div>
      <small style="color:var(--muted)">Auto uses one deck for 2–6 players and two for 7–12. An extra deck is added only if recycling runs out.</small>`
  }
  function renderLobby() {
    const room = state.room;
    const isHost = room.hostId === room.viewerId;
    const cfg = room.config;
    const inviteUrl = `${location.origin}/?room=${room.roomCode}`;
    const t = getThemeMeta();
    const timerSec = cfg.turnTimerSeconds || 0;
    const leaderboard = room.leaderboard || [];

    return `
      <div class="screen-scroll">
        <div class="top-bar">
          <button class="pill-btn" id="btn-leave">← Leave</button>
          <div class="row">
            <button class="pill-btn" id="btn-theme">🎨 ${t.label}</button>
            <button class="pill-btn" id="btn-fx" style="${state.fxEnabled ? "background:var(--accent);color:#0F172A;" : ""}">✨</button>
            <button class="circle-btn" id="btn-sound">${state.soundEnabled ? "🔊" : "🔇"}</button>
          </div>
        </div>

        <div class="panel">
          <div class="row between">
            <button class="pill-btn" id="room-menu">Room · ${room.watchers.length} watching</button>
            ${room.watching ? `<button class="btn btn-success" id="take-seat" ${room.seats.length>=12?"disabled":""}>Take seat</button>` : ""}
            ${isHost ? `<button class="pill-btn" id="privacy">Spectators · ${cfg.openHands?"Open hands":"Hidden hands"}</button>` : ""}
          </div>
          ${arenaUI.bar(room)}<span class="section-label">Share This Room</span>
          <div class="room-code-box">
            <div>
              <div style="font-size:10px;color:var(--muted);font-weight:800;">ROOM CODE</div>
              <div class="room-code-value">${room.roomCode}</div>
            </div>
            <button class="btn btn-primary" id="btn-copy-link" data-url="${inviteUrl}">📋 COPY LINK</button>
          </div>

          <button id="arc-open" style="border:1px solid #dbac63;border-radius:15px;padding:15px 18px;background:radial-gradient(ellipse at top right,#23674f,#0a322a);cursor:pointer;display:flex;align-items:center;justify-content:space-between;text-align:left;color:#ffdfa3;font:bold 21px Georgia;width:100%"><span>♠ &nbsp; Lobby Arcade<small id="arc-info" style="display:block;font:600 12px system-ui;color:#e6eddb;margin-top:5px"></small></span><span>→</span></button>
          <div class="row between">
            <span class="section-label">Players (${room.seats.length} / 12)</span>
            ${leaderboard.length ? `
            <div class="section-label" style="margin-top:4px;">🏆 Room Leaderboard</div>
            <div style="width:100%;display:flex;flex-direction:column;gap:5px;">
              ${leaderboard.slice(0, 12).map((row, idx) => `
                <div class="lb-row">
                  <span>${idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `${idx + 1}.`} ${escapeHtml(row.name)}</span>
                  <span style="color:var(--accent);">${row.wins} ${row.wins === 1 ? "win" : "wins"}</span>
                </div>
              `).join("")}
            </div>
          ` : ""}

          ${isHost ? `
              <div class="row">
                <button class="pill-btn" id="btn-add-bot" ${room.seats.length >= 12 ? "disabled" : ""}>+ AI Bot</button>
                <button class="pill-btn" id="btn-rem-bot">- Bot</button>
              </div>
            ` : ""}
          </div>

          <div style="display:flex;flex-direction:column;gap:6px;">
            ${room.seats.map((s, idx) => {
              const showTeam = cfg.teamMode && cfg.matchFormat !== "KNOCKOUT" && !!sizeFor(room);
              const tId = showTeam ? idx % (room.seats.length / sizeFor(room)) : null;
              return `
                <div class="seat-item">
                  <span>${escapeHtml(s.name)} ${s.id === room.viewerId ? "(You)" : ""}</span>
                  <div class="row">
                    ${tId !== null ? `<span class="badge team-${tId}">${TEAM_LABELS[tId]}</span>` : ""}
                    ${s.id === room.hostId ? `<span class="badge host">HOST</span>` : ""}
                    ${s.isAi ? `<span class="badge bot">AI BOT</span>` : (s.connected ? `<span class="badge safe">READY</span>` : `<span class="badge out">OFFLINE</span>`)}
                  </div>
                </div>
              `;
            }).join("")}
          </div>

          ${leaderboard.length ? `
            <div class="section-label" style="margin-top:4px;">🏆 Room Leaderboard</div>
            <div style="width:100%;display:flex;flex-direction:column;gap:5px;">
              ${leaderboard.slice(0, 12).map((row, idx) => `
                <div class="lb-row">
                  <span>${idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `${idx + 1}.`} ${escapeHtml(row.name)}</span>
                  <span style="color:var(--accent);">${row.wins} ${row.wins === 1 ? "win" : "wins"}</span>
                </div>
              `).join("")}
            </div>
          ` : ""}

          ${room.relay && !isHost ? relaySetup(room,false):""}
          ${isHost ? `
            <button class="btn btn-primary btn-full" id="btn-start-game" ${room.relay?'style="display:none"':""} ${room.seats.length < 2 ? "disabled" : ""}>
              ▶ DEAL CARDS (${room.seats.length} Players)
            </button>

            ${deckChoice(room)}
            <span class="section-label">Match Format</span>
            <div class="row wrap formats">
              ${[["QUICK_GAME", "Quick Game"], ["FIRST_TO_X", "First to Pts"], ["KNOCKOUT", "Knockout"],["RELAY","🏁 Relay Race"]].map(([k, l]) =>
                `<div class="chip ${cfg.matchFormat === k ? "selected" : ""}" data-cfg-format="${k}">${l}</div>`
              ).join("")}
            </div>

            ${room.relay ? relaySetup(room,true) : cfg.matchFormat !== "KNOCKOUT" ? `
              <div class="row between" style="cursor:pointer;" id="btn-team-mode">
                <div>
                  <div class="section-label">Team Mode</div>
                  <div style="font-size:11px;color:var(--muted);">
                    ${sizeFor(room) ? "Equal teams · "+room.seats.length+" players" : "Teams need 4, 6, 8, 9, 10 or 12 players"}
                  </div>
                </div>
                <div class="chip ${cfg.teamMode ? "selected" : ""}" style="flex:0 0 64px;">${cfg.teamMode ? "ON" : "OFF"}</div>
              </div>
              ${cfg.teamMode ? teamChoice(room) : ""}
              ${cfg.teamMode && !!sizeFor(room) ? `
                <div class="shared-settings">
                  <span class="section-label">Team hands</span>
                  <div class="row">
                    <button class="chip ${cfg.sharedHands?"":"selected"}" data-shared="off">Individual Hands</button>
                    <button class="chip ${cfg.sharedHands?"selected":""}" data-shared="on">Shared Hands</button>
                  </div>
                  <small>${cfg.sharedHands?"Seven cards per team. Take turns playing the same hand.":"Seven cards per player."}</small>
                  ${cfg.sharedHands ? `<button class="row between hint-toggle" id="toggle-hints" aria-pressed="${cfg.suggestions}">
                    <span>Teammate Suggestions</span><span class="chip ${cfg.suggestions?"selected":""}">${cfg.suggestions?"ON":"OFF"}</span>
                  </button><small>Tap a card on a teammate’s turn to suggest it privately.</small>` : ""}
                </div>
                <button class="pill-btn" id="btn-shuffle-teams" style="align-self:flex-start;">🔀 Shuffle Teams</button>
              ` : ""}
            ` : ""}

            ${cfg.matchFormat === "FIRST_TO_X" ? `
              <div class="row between">
                <span class="section-label">Points to Win</span>
                <div class="row">
                  ${[2,3,5,7].map(p => `<div class="chip ${cfg.targetPoints === p ? "selected" : ""}" style="min-width:38px;" data-cfg-pts="${p}">${p}</div>`).join("")}
                </div>
              </div>
            ` : ""}

            <span class="section-label">AI Difficulty</span>
            <div class="row">
              ${[["EASY", "Easy"], ["MEDIUM", "Medium"], ["HARD", "Hard"]].map(([k, l]) =>
                `<div class="chip ${cfg.aiDifficulty === k ? "selected" : ""}" data-cfg-diff="${k}">${l}</div>`
              ).join("")}
            </div>

            <button class="btn btn-ghost btn-full" data-lab="open">♠ AI Arena · Watch bots play</button>
            <span class="section-label">Bot Speed</span>
            <div class="row">
              ${[["SLOW", "Slow"], ["NORMAL", "Normal"], ["FAST", "Fast"]].map(([k, l]) =>
                `<div class="chip ${cfg.gameSpeed === k ? "selected" : ""}" data-cfg-speed="${k}">${l}</div>`
              ).join("")}
            </div>

            <div class="row between" style="cursor:pointer;" id="btn-no-assist">
              <div>
                <div class="section-label">No Assist Mode</div>
                <div style="font-size:11px;color:var(--muted);">Cards don't lift — wrong card = back + 1 & lose turn</div>
              </div>
              <div class="chip ${cfg.noAssist ? "selected" : ""}" style="flex:0 0 64px;">${cfg.noAssist ? "ON" : "OFF"}</div>
            </div>

            <div class="row between" style="cursor:pointer;" id="btn-special-powers" ${room.relay?"hidden":""}>
              <div>
                <div class="section-label">⚡ Special Powers Mode</div>
                <div style="font-size:11px;color:var(--muted);">Every 5–9 turns, 1 random player gets a secret power!</div>
              </div>
              <div class="chip ${cfg.specialPowers ? "selected" : ""}" style="flex:0 0 64px;">${cfg.specialPowers ? "ON" : "OFF"}</div>
            </div>

            <span class="section-label">Turn Timer (Miss Go on Timeout — No Pickup)</span>
            <div class="row">
              ${[[0, "OFF"], [10, "10s"], [15, "15s"], [20, "20s"], [30, "30s"]].map(([s, l]) =>
                `<div class="chip ${timerSec === s ? "selected" : ""}" data-cfg-timer="${s}">${l}</div>`
              ).join("")}
            </div>
            <div class="row">
              <input class="text-input" id="input-custom-timer" type="number" min="5" max="120" placeholder="Custom secs (5–120)" value="${timerSec > 0 ? timerSec : ""}" style="padding:8px 10px;font-size:13px;" />
              <button class="btn btn-ghost" id="btn-set-timer" style="padding:8px 14px;font-size:12px;">SET</button>
            </div>
          ` : `
            <div style="text-align:center;color:var(--muted);font-size:13px;padding:8px 0;">
              Waiting for host to deal cards.
              ${cfg.teamMode && cfg.sharedHands && !!sizeFor(room) ? `<div>Shared Hands · 7 per team · Suggestions ${cfg.suggestions?"on":"off"}</div>` : ""}
              ${timerSec > 0 ? `<div style="margin-top:4px;color:var(--accent);font-weight:800;">⏱ Turn Timer: ${timerSec}s</div>` : ""}
              ${cfg.specialPowers ? `<div style="margin-top:4px;color:#FACC15;font-weight:800;">⚡ Special Powers Mode ON</div>` : ""}
            </div>
          `}

          ${leaderboard.length ? `
            <span class="section-label" style="margin-top:4px;">🏆 Room Leaderboard</span>
            <div style="display:flex;flex-direction:column;gap:5px;">
              ${leaderboard.map((row, idx) => `
                <div class="lb-row">
                  <span>${idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `${idx + 1}.`} ${escapeHtml(row.name)}</span>
                  <span style="color:var(--accent);">${row.wins} ${row.wins === 1 ? "win" : "wins"}</span>
                </div>
              `).join("")}
            </div>
          ` : ""}
        </div>
      </div>
    `;
  }

  function canSuggest(gs) {
    return gs.config.suggestions && gs.phase==="PLAYING" && !gs.awaitingSuitChoice &&
      gs.teamView?.suggestions && gs.players[gs.currentPlayerIndex].id !== state.room.viewerId;
  }

  // Only patch the card highlights. Receiving a hint must not interrupt a drag or tap.
  function paintTeamView() {
    const gs = state.room?.gameState;
    const status = document.getElementById("team-status");
    if (!status || !gs) return;
    const viewer = state.room.viewerId;
    const actor = gs.players[gs.currentPlayerIndex];
    const me = gs.players.find(p=>p.id===viewer);
    if (!me) return;
    const {selection=[], suggestions=[]} = gs.teamView || {};
    const labels = [];
    const mine = actor.id===viewer;
    document.querySelectorAll("#hand-inner [data-card-id]").forEach(el=>{
      const cid=el.dataset.cardId;
      const index=selection.indexOf(cid);
      el.classList.toggle("team-choice", !mine && index>=0);
      if (!mine && index>=0) el.dataset.pick=index+1;
      else delete el.dataset.pick;
      el.classList.toggle("team-hint", suggestions.some(s=>s.cardId===cid));
    });
    for (const hint of suggestions) {
      const c=actor.hand.find(c=>c.id===hint.cardId);
      if (c) labels.push((hint.playerId===viewer?"You":hint.name)+" → "+c.rank+SUIT_SYMBOLS[c.suit]);
    }
    if (gs.config.matchFormat==="RELAY") {
      document.querySelectorAll("[data-advice]").forEach(el=>{
        el.classList.toggle("advised", suggestions.some(h=>h.cardId===el.dataset.advice));
        el.classList.toggle("picked", selection.includes(el.dataset.advice));
      });
      status.textContent=labels.join(" · ") || (canSuggest(gs) && state.seeRunner?"Tap a card above to suggest it":"");
      return;
    }
    status.textContent = labels.join("   ·   ") || (canSuggest(gs) ? "Tap a card to suggest" :
      (!mine && actor.teamId===me.teamId ? "Teammate playing" : "Shared hand"));
  }

  function renderTable() {
    const room = state.room;
    const gs = room.gameState;
    const viewerIdx = gs.players.findIndex(p => p.id === room.viewerId);
    const relay = gs.config.matchFormat==="RELAY";
    const bottomIdx = viewerIdx >= 0 ? viewerIdx : relay ? Math.max(0,gs.players.findIndex(p=>p.teamId===0 && p.relayStatus==="active")) : 0;
    const bottom = gs.players[bottomIdx];
    const me = room.watching ? {...bottom, hand:[], secretPower:null} : bottom;
    const runners = gs.players.filter(p=>p.relayStatus==="active").sort((a,b)=>a.teamId-b.teamId);
    const runner = runners.find(p=>p.teamId===me.teamId);
    const total = relay ? runners.length : gs.players.length;
    const clockwiseOpps = [];
    for (let off = 1; off < total; off++) {
      clockwiseOpps.push(relay ? runners[(me.teamId+off)%total] : gs.players[(bottomIdx+off)%total]);
    }

    let leftOpp = null, rightOpp = null, topOpps = [];
    if (clockwiseOpps.length === 1) topOpps = [clockwiseOpps[0]];
    else if (clockwiseOpps.length === 2) { leftOpp = clockwiseOpps[0]; rightOpp = clockwiseOpps[1]; }
    else {
      leftOpp = clockwiseOpps[0];
      rightOpp = clockwiseOpps[clockwiseOpps.length - 1];
      topOpps = clockwiseOpps.slice(1, -1);
    }

    const leftSeats = leftOpp ? [leftOpp] : [], rightSeats = rightOpp ? [rightOpp] : [];
    if (total >= 7) leftSeats.unshift(topOpps.shift());
    if (total >= 8) rightSeats.unshift(topOpps.pop());
    if (total >= 11) leftSeats.unshift(topOpps.shift());
    if (total >= 12) rightSeats.unshift(topOpps.pop());
    const curPlayer = gs.players[gs.currentPlayerIndex];
    const next = gs.players[gs.nextPlayerIndex];
    const mine = curPlayer.id === room.viewerId;
    const shared = gs.config.sharedHands && !room.watching;
    const isMyTurn = mine && gs.phase === "PLAYING" && !gs.awaitingSuitChoice;
    const noAssist = gs.config.noAssist;
    const playableSet = new Set(gs.playableFirstCardIds || []);
    const selectedCards = state.selectedIds.map(id => me.hand.find(c => c.id === id)).filter(Boolean);

    // Check if knocking can be armed for the current selection
    const remAfterSel = me.hand.filter(c => !state.selectedIds.includes(c.id));
    const canArmKnock = isMyTurn && !me.hasKnocked && selectedCards.length > 0 && canWinInOneTurn(remAfterSel);
    const canPressKnock = gs.canKnockNow || canArmKnock || state.knockArmed;

    // Constant side-gap dynamic overlap for 7+ cards
    const isLandscape = window.innerWidth > window.innerHeight && window.innerHeight <= 540;
    const cardW = arenaUI.compact()? (isLandscape?72:98) : state.bigCards ? (isLandscape ? 68 : 92) : (isLandscape ? 56 : 72);
    const defaultStep = cardW - (state.bigCards ? 22 : 18);
    const availW = Math.max(cardW, window.innerWidth - 24);
    const natW = me.hand.length <= 1 ? cardW : cardW + defaultStep * (me.hand.length - 1);
    let step = defaultStep;
    if (me.hand.length > 1 && natW > availW) {
      step = Math.max(state.bigCards ? 18 : 14, Math.min(defaultStep, (availW - cardW) / (me.hand.length - 1)));
    }
    const longHand = cardW + Math.round(step)*Math.max(0,me.hand.length-1)>window.innerWidth-12;
    const marginLeft = Math.round((longHand ? Math.max(step,25) : step) - cardW);

    function oppBubble(p) {
      if (room.thinkingBotId === p.id && room.thinkingCue) {
        return `<div class="seat-bubble thinking">${escapeHtml(room.thinkingCue)}</div>`;
      }
      if (gs.seatBubble && gs.seatBubble.playerId === p.id) {
        return `<div class="seat-bubble">${escapeHtml(gs.seatBubble.text)}</div>`;
      }
      return "";
    }

    function oppTag(p) {
      const isTurn = curPlayer.id === p.id && gs.phase === "PLAYING";
      const isKnocking = p.hasKnocked && !p.isEliminated && !p.isSafeThisRound;
      const countText = p.isEliminated ? "OUT" : (p.isSafeThisRound ? "SAFE" : `${p.cardCount}`);
      const pts = gs.config.matchFormat === "FIRST_TO_X" ? `<span>${p.points}p</span>` : "";
      const tDot = (p.teamId !== null && p.teamId !== undefined) ? `<span class="team-dot team-${p.teamId}"></span>` : "";
      const badges = [
        isKnocking ? `<span class="badge knock">KNOCKING!</span>` : "",
        p.hasSecretPower ? `<span class="badge mystery-power">⚡ ?</span>` : "",
        p.shieldActive ? `<span class="badge shield-badge">🛡</span>` : "",
        p.frozenTurns > 0 ? `<span class="badge frozen-badge">🧊</span>` : "",
        p.extraTurns > 0 ? `<span class="badge host">⚡2×</span>` : "",
      ].filter(Boolean).join(" ");
      return `
        <div class="opp-tag ${isTurn ? "turn" : ""} ${isKnocking && state.fxEnabled ? "knock-heartbeat" : ""}">
          ${tDot}
          <span class="seat-name">${escapeHtml(p.name)}</span>
          <span class="opp-count">${countText}</span>
          ${pts}
        </div>
        ${badges ? `<div class="row" style="gap:3px;">${badges}</div>` : ""}
        ${oppBubble(p)}
      `;
    }

    const revealOthers = Boolean((room.watching && room.config.openHands) || (gs.canSpectateCards && state.revealSpectatorCards) || gs.isXrayActive);

    function renderTopOpp(p) {
      if (revealOthers && p.hand && p.hand.length && !p.isEliminated) {
        const chips = p.hand.map(c =>
          `<span class="compact-chip ${RED_SUITS.has(c.suit) ? "red" : "black"}">${c.rank}${SUIT_SYMBOLS[c.suit]}</span>`
        ).join("");
        return `
          <div class="opp-seat" data-seat-id="${p.id}">
            <div class="row wrap" style="justify-content:center;gap:3px;max-width:210px;">${chips}</div>
            ${oppTag(p)}
          </div>
        `;
      }
      const cnt = p.isEliminated ? 0 : Math.min(p.cardCount, 8);
      return `
        <div class="opp-seat" data-seat-id="${p.id}">
          <div class="opp-cards-h">${"<div class='mini-back'></div>".repeat(cnt)}</div>
          ${oppTag(p)}
        </div>
      `;
    }

    function renderSideOpp(p, isLeft) {
      if (revealOthers && p.hand && p.hand.length && !p.isEliminated) {
        const chips = p.hand.map(c =>
          `<span class="compact-chip ${RED_SUITS.has(c.suit) ? "red" : "black"}">${c.rank}${SUIT_SYMBOLS[c.suit]}</span>`
        ).join("");
        const stack = `<div style="display:flex;flex-direction:column;gap:3px;">${chips}</div>`;
        const meta = `<div class="opp-seat" style="align-items:${isLeft ? "flex-start" : "flex-end"};">${oppTag(p)}</div>`;
        return `<div class="side-seat" data-seat-id="${p.id}">${isLeft ? stack + meta : meta + stack}</div>`;
      }
      const cnt = p.isEliminated ? 0 : Math.min(p.cardCount, 7);
      const stack = `<div class="opp-cards-v" >${"<div class='mini-back-v'></div>".repeat(cnt)}</div>`;
      const meta = `<div class="opp-seat" style="align-items:${isLeft ? "flex-start" : "flex-end"};">${oppTag(p)}</div>`;
      return `<div class="side-seat" data-seat-id="${p.id}">${isLeft ? stack + meta : meta + stack}</div>`;
    }

    let promptHtml = "";
    if (gs.pendingSkipCount > 0) {
      promptHtml = `<div class="prompt-pill warn">${escapeHtml(curPlayer.name)}: MISS A GO! Play an 8 or tap Miss a Go</div>`;
    } else if (gs.pendingDrawCount > 0) {
      promptHtml = `<div class="prompt-pill danger">${escapeHtml(curPlayer.name)}: +${gs.pendingDrawCount} Stack — 2/Black Jack, Red Jack, or Take</div>`;
    } else if (gs.mustCoverKingSuit) {
      promptHtml = `<div class="prompt-pill info">${escapeHtml(curPlayer.name)}: Cover King with ${SUIT_NAMES[gs.mustCoverKingSuit]} ${SUIT_SYMBOLS[gs.mustCoverKingSuit]} or Draw</div>`;
    }

    const drawBtnLabel = gs.pendingSkipCount > 0
      ? "MISS A GO"
      : gs.pendingDrawCount > 0
        ? `TAKE +${gs.pendingDrawCount}`
        : gs.mustCoverKingSuit ? "DRAW 1" : "DRAW";

    const fmtTag = gs.config.matchFormat === "FIRST_TO_X"
      ? `R${gs.roundNumber} • ${me.points}/${gs.config.targetPoints}`
      : gs.config.matchFormat === "KNOCKOUT" ? `KO R${gs.roundNumber}` : room.roomCode;

    const tensionTier = getTensionTier(gs);
    const tensionCls = tensionTier ? `tension-${tensionTier}` : "";
    const secsLeft = getTurnSecondsLeft();

    return `
      <div class="table-root ${arenaUI.compact()?"controller":""} ${relay?"relay-table":""} ${total>=7?"large-table":""} ${total>=9?"full-table":""} ${room.watching?"watch-mode":""}">
        <div class="table-top-band">
          <div class="corner-left">
            <button class="pill-btn" id="room-menu">☰ ${fmtTag} · ${room.watchers.length} watching</button>
          </div>
          <div class="top-opponents">${topOpps.map(renderTopOpp).join("")}</div>
          <div class="corner-right">
            ${gs.canSpectateCards ? `<button class="circle-btn light" id="btn-spectate-eye" style="background:${revealOthers ? "#FACC15" : "var(--accent)"};" title="Show/Hide Cards">${revealOthers ? "👁" : "🙈"}</button>` : ""}
            <button class="circle-btn light" id="btn-big-cards" style="font-size:13px;font-weight:900;${state.bigCards ? "background:var(--accent);color:#0F172A;" : ""}" title="Toggle Big Cards">A+</button>
            <button class="circle-btn light" id="btn-fx" style="${state.fxEnabled ? "background:var(--accent);color:#0F172A;" : "opacity:0.65;"}" title="Toggle Table FX">✨</button>
            <button class="circle-btn light" id="btn-theme" title="Switch Theme">🎨</button>
            <button class="circle-btn light" id="btn-sound" title="Sound">${state.soundEnabled ? "🔊" : "🔇"}</button>
          </div>
        </div>

        ${arenaUI.bar(room)}
        ${relay?raceTracker(gs):""}
        ${relay && curPlayer.leg>1 && !curPlayer.turns && gs.pendingDrawCount>=10 ? `<div class="relay-welcome">🏁 Welcome to the race! ${escapeHtml(curPlayer.name)} faces +${gs.pendingDrawCount}</div>`:""}
        <div class="turn-strip ${mine?"mine":""}" aria-live="polite">
          <strong>${mine?"YOUR TURN":escapeHtml(curPlayer.name.toUpperCase())+"’S TURN"}</strong>
          ${next ? `<span>${gs.direction===1?"↻":"↺"} Next · ${next.id===room.viewerId?"You":escapeHtml(next.name)}</span>` : ""}
        </div>
        <div class="table-middle-band">
          <div class="side-slot left">${leftSeats.map(p=>renderSideOpp(p,true)).join("")}</div>

          <div class="center-ring-col">
            <div class="center-ring-wrap ${tensionCls}">
              ${renderRingSVG(gs.direction)}
              <div class="piles-row">
                <div class="pile-slot" id="pile-draw">
                  <div class="card pile-card back"><div class="card-back-inner"><span class="deck-count">${gs.drawPileCount}</span></div></div>
                  ${gs.pendingDrawCount > 0 ? `<span class="stack-badge ${tensionCls}">+${gs.pendingDrawCount}</span>` : ""}
                </div>
                <div class="pile-slot" id="pile-discard">
                  ${gs.discardTop ? renderCardHTML(gs.discardTop, { pile: true, style: "transform:rotate(8deg);" }) : ""}
                </div>
              </div>
            </div>
            <div class="suit-pill ${RED_SUITS.has(gs.activeSuit)?"red-suit":""}">
              ${gs.awaitingSuitChoice ? "Picking suit…" : `<b>${SUIT_SYMBOLS[gs.activeSuit]}</b> ${SUIT_NAMES[gs.activeSuit].toUpperCase()}`}
            </div>

            <div class="you-tab ${mine || (room.watching && bottomIdx===gs.currentPlayerIndex) ? "turn" : ""} ${me.hasKnocked && state.fxEnabled ? "knock-heartbeat" : ""}" data-seat-id="${me.id}">
              ${(me.teamId !== null && me.teamId !== undefined) ? `<span class="team-dot team-${me.teamId}"></span>` : ""}
              <span>${escapeHtml(me.name.toUpperCase())}</span>
              <span>${me.cardCount}</span>
              ${me.shieldActive ? `<span>🛡</span>` : ""}
              ${me.frozenTurns > 0 ? `<span>🧊</span>` : ""}
              ${me.extraTurns > 0 ? `<span>⚡2×</span>` : ""}
            </div>
            <span id="turn-timer" class="timer-pill ${secsLeft !== null && secsLeft <= 3 ? "urgent" : secsLeft !== null && secsLeft <= 5 ? "warn" : ""}" style="margin-top:6px;display:${secsLeft !== null ? "inline-flex" : "none"};">${secsLeft !== null ? escapeHtml(formatTimerLabel(secsLeft)) : ""}</span>
          </div>

          <div class="side-slot right">${rightSeats.map(p=>renderSideOpp(p,false)).join("")}</div>
        </div>

        <div class="table-bottom-band">
          ${relay && !room.watching?relayPanel(gs,me,runner):""}
          <div class="row" style="gap:6px;flex-wrap:wrap;justify-content:center;">
            ${room.watching ? `<div class="watch-info">Watching · ${room.config.openHands ? "Open hands" : "Hidden hands"}</div>` : ""}
            ${room.watching && room.config.openHands ? `<div class="watch-hand">${bottom.hand.map(c=>escapeHtml(c.rank)+SUIT_SYMBOLS[c.suit]).join(" ")}</div>` : ""}
            ${shared ? `<div class="team-strip"><strong><i class="team-dot team-${me.teamId}"></i>${TEAM_FULL[me.teamId]} · ${me.cardCount}</strong><span id="team-status" aria-live="polite"></span></div>` : ""}
            ${promptHtml}
            ${me.secretPower ? `<button class="power-btn" id="btn-open-power" ${shared && !isMyTurn?"disabled":""}>⚡ ${escapeHtml(me.secretPower.icon)} ${escapeHtml(me.secretPower.name)}</button>` : ""}
          </div>
          <div class="action-bar ${relay && me.relayStatus!=="active"?"on-bench":""}">
            <button class="btn btn-success" id="btn-play" ${(!isMyTurn || !selectedCards.length) ? "disabled" : ""}>PLAY${selectedCards.length > 1 ? ` (${selectedCards.length})` : ""}</button>
            <button class="btn btn-knock ${(me.hasKnocked || state.knockArmed) ? "active" : ""}" id="btn-knock" ${(!canPressKnock || me.hasKnocked) ? "disabled" : ""}>
              🔔 ${me.hasKnocked ? "KNOCKED!" : state.knockArmed ? "KNOCK ON" : "KNOCKING"}
            </button>
            <button class="btn ${gs.pendingDrawCount > 0 ? "btn-danger" : "btn-ghost"}" id="btn-draw" ${!isMyTurn ? "disabled" : ""}>${drawBtnLabel}</button>
            <button class="btn btn-ghost" id="btn-sort" ${shared && !isMyTurn?"disabled":""}>⇅ ${state.sortBySuit ? "SUIT" : "RANK"}</button>
            <div class="reaction-wrap">
              <button class="btn btn-ghost" id="btn-react-toggle" ${room.hasReactedThisRound ? "disabled" : ""} style="padding:8px 10px;" title="${room.hasReactedThisRound ? "1 reaction per round" : "Send Reaction"}">
                ${room.hasReactedThisRound ? "✓" : "😊"}
              </button>
              ${state.showReactionTray && !room.hasReactedThisRound ? `
                <div class="reaction-tray">
                  ${REACTION_EMOJIS.map(em => `<button class="reaction-emoji-btn" data-react-emoji="${em}">${em}</button>`).join("")}
                </div>
              ` : ""}
            </div>
          </div>

          <div class="hand-wrap ${longHand?"wide-hand":""}" id="hand-wrap" ${relay && me.relayStatus==="finished"?'style="display:none"':""}>
            <div class="hand-inner" id="hand-inner">
              ${me.hand.map((c, idx) => {
                const selIdx = state.selectedIds.indexOf(c.id);
                const isSel = selIdx >= 0;
                const isPlayableHint = !noAssist && isMyTurn && (
                  selectedCards.length > 0
                    ? (!isSel && canChainCards([...selectedCards, c]))
                    : playableSet.has(c.id)
                );
                const ml = idx === 0 ? "" : `margin-left:${marginLeft}px;`;
                return renderCardHTML(c, {
                  cardId: true,
                  index: idx,
                  playable: isPlayableHint,
                  selected: isSel,
                  dimmed: !noAssist && isMyTurn && !isPlayableHint && !isSel,
                  order: isSel ? selIdx + 1 : 0,
                  style: ml,
                });
              }).join("")}
            </div>
          </div>
        </div>

        ${relay && state.lanes && gs.phase==="PLAYING"?raceLineup(gs):""}
        ${state.showRecent ? `
          <div class="recent-card" id="recent-card">
            <div class="section-label" style="margin-bottom:5px;">Recent Plays</div>
            ${gs.recentMoves.length ? [...gs.recentMoves].reverse().map(m => `<div style="font-size:12px;margin:2px 0;">• ${escapeHtml(m)}</div>`).join("") : `<div style="font-size:12px;color:var(--muted);">No moves yet</div>`}
          </div>
        ` : ""}

        <div id="xray-bar" class="xray-bar" style="display:${gs.isXrayActive ? "block" : "none"};">👁 X-RAY VISION</div>
        ${state.activePopup ? renderPopupHTML(state.activePopup) : ""}
        ${(state.showPowerModal && me.secretPower && gs.phase === "PLAYING") ? renderPowerModalHTML(gs, me, isMyTurn) : ""}
        ${(!room.watching && gs.awaitingSuitChoice && gs.currentPlayerIndex === bottomIdx && gs.phase === "PLAYING") ? renderSuitPickerHTML() : ""}
        ${(gs.phase === "ROUND_OVER" || gs.phase === "MATCH_OVER") ? renderEndModalHTML(room, gs) : ""}
      </div>
    `;
  }

  function renderPowerModalHTML(gs, me, isMyTurn) {
    const pw = me.secretPower;
    const opps = gs.players.filter(p => p.id !== me.id && (!gs.config.sharedHands || p.teamId !== me.teamId) && !p.isEliminated && !p.isSafeThisRound);
    const needTarget = pw.needsTargetPlayer;
    const needCard = pw.needsCard;
    const needSuit = pw.needsSuit;

    let blockedReason = "";
    if (!isMyTurn) blockedReason = "Wait for your turn to activate this power.";
    else if (pw.id === "MIRROR_BOUNCE" && gs.pendingDrawCount <= 0 && gs.pendingSkipCount <= 0) {
      blockedReason = "Ready! Activate when a +2, +5, or 8 Skip is aimed at you.";
    } else if (pw.id === "FORCED_GIFT" && me.hand.length < 2) {
      blockedReason = "You can't use Forced Gift on your last card!";
    }

    const ready = !blockedReason
      && (!needTarget || Boolean(state.powerTargetId))
      && (!needCard || Boolean(state.powerCardId))
      && (!needSuit || Boolean(state.powerSuit));

    return `
      <div class="modal-backdrop" id="power-backdrop">
        <div class="modal-card">
          <div style="font-size:34px;line-height:1;">${escapeHtml(pw.icon)}</div>
          <div style="font-size:19px;font-weight:900;color:var(--accent);text-align:center;">${escapeHtml(pw.name)}</div>
          <div style="font-size:13px;line-height:1.45;text-align:center;color:var(--text);background:rgba(255,255,255,0.08);border-radius:12px;padding:10px 12px;width:100%;">
            ${escapeHtml(pw.desc)}
          </div>

          ${needTarget ? `
            <div class="section-label" style="align-self:flex-start;">Choose Target Player</div>
            <div style="width:100%;display:flex;flex-direction:column;gap:6px;">
              ${opps.map(o => `
                <button class="power-target-btn ${state.powerTargetId === o.id ? "selected" : ""}" data-pw-target="${o.id}">
                  <span>${escapeHtml(o.name)} ${o.hasKnocked ? "🔔" : ""}</span>
                  <span class="badge">${o.cardCount} cards</span>
                </button>
              `).join("")}
            </div>
          ` : ""}

          ${needCard ? `
            <div class="section-label" style="align-self:flex-start;">Choose 1 Card From Your Hand</div>
            <div class="row wrap" style="justify-content:center;gap:6px;">
              ${me.hand.map(c => `
                <button class="compact-chip power-card-pick ${RED_SUITS.has(c.suit) ? "red" : "black"} ${state.powerCardId === c.id ? "selected" : ""}" data-pw-card="${c.id}">
                  ${c.rank}${SUIT_SYMBOLS[c.suit]}
                </button>
              `).join("")}
            </div>
          ` : ""}

          ${needSuit ? `
            <div class="section-label" style="align-self:flex-start;">Choose New Suit</div>
            <div class="row" style="gap:10px;">
              ${["SPADES", "CLUBS", "HEARTS", "DIAMONDS"].map(s => `
                <button class="suit-choice-btn" data-pw-suit="${s}" style="width:54px;height:54px;font-size:28px;color:${RED_SUITS.has(s) ? "#D62828" : "#141821"};${state.powerSuit === s ? "outline:3px solid #FACC15;transform:scale(1.08);" : ""}">
                  ${SUIT_SYMBOLS[s]}
                </button>
              `).join("")}
            </div>
          ` : ""}

          ${blockedReason ? `<div style="font-size:12px;color:#FDE047;font-weight:700;text-align:center;">${escapeHtml(blockedReason)}</div>` : ""}

          <div class="row" style="width:100%;margin-top:4px;">
            <button class="btn btn-ghost" style="flex:1;" id="btn-close-power">CLOSE</button>
            <button class="btn btn-primary" style="flex:1;" id="btn-activate-power" ${ready ? "" : "disabled"}>⚡ ACTIVATE</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderPopupHTML(ev) {
    const colors = {
      PICK_UP_STACK: "#DC2626", KNOCKING_PENALTY: "#DC2626", WRONG_CARD_PENALTY: "#DC2626",
      CANCELLED: "#16A34A", SAFE: "#16A34A", MISS_A_GO: "#D97706",
      REVERSE: "#7C3AED", COVER_KING: "#1D4ED8", SUIT_CHANGE: "#0F172A",
      KNOCKING: "#FACC15", WIN: "#FACC15",
      POWER_USED: "#7C3AED", POWER_XRAY: "#0284C7", POWER_SHIELD: "#0284C7",
      SHIELD_BLOCK: "#0284C7", POWER_FREEZE: "#0891B2", MIRROR_BOUNCE: "#9333EA",
    };
    const bg = colors[ev.effect||ev.type] || "#1E293B";
    const fg = (ev.type === "KNOCKING" || ev.type === "WIN") ? "#0F172A" : "#FFFFFF";
    return `
      <div class="popup-banner" style="background:${bg};color:${fg};">
        <div class="popup-title">${escapeHtml(ev.title)}</div>
        ${ev.subtitle ? `<div class="popup-sub">${escapeHtml(ev.subtitle)}</div>` : ""}
      </div>
    `;
  }

  function renderSuitPickerHTML() {
    return `
      <div class="modal-backdrop">
        <div class="modal-card">
          <div class="section-label" style="font-size:15px;">Choose the New Suit</div>
          <div class="row" style="gap:12px;margin-top:6px;">
            ${["SPADES","CLUBS","HEARTS","DIAMONDS"].map(s => `
              <button class="suit-choice-btn" data-pick-suit="${s}" style="color:${RED_SUITS.has(s) ? "#D62828" : "#141821"};">${SUIT_SYMBOLS[s]}</button>
            `).join("")}
          </div>
        </div>
      </div>
    `;
  }

  function renderEndModalHTML(room, gs) {
    const isHost = room.hostId === room.viewerId;
    const isMatchOver = gs.phase === "MATCH_OVER";
    const winner = gs.players.find(p => p.id === gs.matchWinnerId);
    const winTeam = gs.matchWinnerTeamId;
    const ko = gs.players.find(p => p.id === gs.eliminatedThisRoundId);
    const title = (isMatchOver && winTeam !== null && winTeam !== undefined)
      ? `${(TEAM_FULL[winTeam] || "TEAM").toUpperCase()} WINS!`
      : (isMatchOver && winner) ? `${winner.name.toUpperCase()} WINS!`
      : ko ? `${ko.name.toUpperCase()} KNOCKED OUT!` : `ROUND ${gs.roundNumber} COMPLETE`;

    const last5 = gs.lastFiveCards || [];
    const awards = isMatchOver ? (room.matchAwards || []) : [];
    const leaderboard = isMatchOver ? (room.leaderboard || []) : [];

    return `
      <div class="modal-backdrop">
        <div class="modal-card">
          <div class="${isMatchOver && state.fxEnabled ? "winner-glow-title" : ""}" style="${isMatchOver && state.fxEnabled ? "" : "font-size:22px;font-weight:900;color:var(--accent);text-align:center;"}">${escapeHtml(title)}</div>

          ${isMatchOver && gs.scene?.cards?.length ? '<button class="btn btn-ghost" id="watch-finish">↻ Watch winning play</button>' : ""}
          ${isMatchOver&&gs.scene?.signer?`<div class="ac-row">
           <button class="ac-btn gold" id="reel">Highlights</button>
           <button class="ac-btn" id="photo">Photo finish</button>
           <button class="ac-btn" id="sign">Signed card</button>
           ${room.watching?"":'<button class="ac-btn" id="review">My analysis</button>'}</div>`:""}
          ${awards.length ? `
            <div class="section-label">Match Awards</div>
            <div style="width:100%;display:flex;flex-direction:column;gap:6px;">
              ${awards.map(a => `
                <div class="award-chip">
                  <span>${escapeHtml(a.icon || "🏆")} <strong>${escapeHtml(a.title)}</strong> · ${escapeHtml(a.player || a.playerName || "")}</span>
                  <span style="color:var(--accent);font-weight:800;">${escapeHtml(a.detail)}</span>
                </div>
              `).join("")}
            </div>
          ` : ""}

          ${last5.length ? `
            <div class="section-label">Last ${last5.length} Cards Played</div>
            <div class="row wrap" style="justify-content:center;gap:6px;">
              ${last5.map((c, i) => `<span class="compact-chip ${RED_SUITS.has(c.suit) ? "red" : "black"} ${i === last5.length - 1 ? "highlight" : ""}">${c.rank}${SUIT_SYMBOLS[c.suit]}</span>`).join("")}
            </div>
          ` : ""}

          <div style="width:100%;display:flex;flex-direction:column;gap:8px;margin-top:4px;">
            ${gs.players.map(p => {
              const right = gs.config.matchFormat === "RELAY" ? `${p.turns} turns · ${p.pickups} picked up · ${p.relayStatus}` : gs.config.matchFormat === "KNOCKOUT"
                ? (p.isEliminated ? "ELIMINATED" : "SURVIVED")
                : gs.config.matchFormat === "FIRST_TO_X"
                  ? `${p.points} / ${gs.config.targetPoints} pts`
                  : (p.id === gs.matchWinnerId ? "WINNER" : `${p.hand.length} left`);
              return `
                <div style="background:rgba(255,255,255,0.1);border-radius:12px;padding:8px 12px;">
                  <div class="row between">
                    <strong style="font-size:14px;">${escapeHtml(p.name)}</strong>
                    <strong style="font-size:13px;color:${p.isEliminated ? "var(--danger)" : "var(--accent)"};">${right}</strong>
                  </div>
                  ${p.hand.length ? `
                    <div class="row wrap" style="gap:4px;margin-top:6px;">
                      ${p.hand.map(c => `<span class="compact-chip ${RED_SUITS.has(c.suit) ? "red" : "black"}">${c.rank}${SUIT_SYMBOLS[c.suit]}</span>`).join("")}
                    </div>
                  ` : ""}
                </div>
              `;
            }).join("")}
          </div>

          ${leaderboard.length ? `
            <div class="section-label" style="margin-top:4px;">🏆 Room Leaderboard</div>
            <div style="width:100%;display:flex;flex-direction:column;gap:5px;">
              ${leaderboard.slice(0, 12).map((row, idx) => `
                <div class="lb-row">
                  <span>${idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `${idx + 1}.`} ${escapeHtml(row.name)}</span>
                  <span style="color:var(--accent);">${row.wins} ${row.wins === 1 ? "win" : "wins"}</span>
                </div>
              `).join("")}
            </div>
          ` : ""}

          ${!room.watching?'<div class="tvbar"><button data-tv="panel">📺 Arena</button><button data-tv="watch">Watch Arena</button><button data-tv="ready" class="'+(room.tv.ready.includes(room.viewerId)?'on':'')+'">Ready ('+room.tv.ready.length+')</button></div>':""}
          ${isHost && room.aiReview?.length?'<button class="pill-btn" data-lab="review">AI decision analysis</button>':""}
          <button class="pill-btn" id="end-room">Room & players</button>
          ${isHost ? `
            <div class="row" style="width:100%;margin-top:6px;">
              <button class="btn btn-ghost" style="flex:1;" id="btn-to-lobby">LOBBY</button>
              <button class="btn btn-primary" style="flex:1;" id="${isMatchOver ? "btn-play-again" : "btn-next-round"}">
                ${gs.config.matchFormat==="RELAY"?"SET ORDER":isMatchOver ? "PLAY AGAIN" : "NEXT ROUND"}
              </button>
            </div>
          ` : `<div style="font-size:12px;color:var(--muted);">Waiting for host…</div>`}
        </div>
      </div>
    `;
  }

  function renderRulesModal() {
    const items = [
      ["Classic Relay", "Finish your own seven cards to pass the baton. The next team plays next. Tap the race tracker for the order. Waiting and finished runners can view their teammate’s hand. No special powers."],
      ["Shared Hands", "Each team starts with seven cards. Only the current player can change the hand or use a team power. When suggestions are on, tap a card to suggest it to a teammate and tap again to clear it."],
      ["Setup", "7 cards each. Up to 12 players. Auto uses one deck for 2–6 and two for 7–12. The host can choose up to three. Empty stock recycles before another deck is added. No stack limit. Match top suit or rank, or draw 1 and end turn. First to 0 wins!"],
      ["Sets & Chains", "Drop multiple same-rank cards, chain 2s + Jacks together, or chain King(s) + same-suit cover."],
      ["2s (+2) & Black Jacks (+5)", "Stackable together! Red Jacks (♦/♥) cancel every 2 / Black Jack before them."],
      ["8s (Miss a Go)", "Skips next player(s); deflect with an 8 to pass 1 skip forward. Returns to you in 1v1."],
      ["Queens & Kings", "Queens reverse (returns to you in 1v1). Kings must be covered with same suit (or mid-game Ace); can't win on King."],
      ["Aces", "Wild mid-game (except on active 2/Black Jack/8). Finishing Ace(s) must have matching bottom Ace (#1) or top Ace."],
      ["Knocking & Mistakes", "Press KNOCKING when 1 turn from winning! Forgetting or playing wrong cards returns your cards + draws 1."],
      ["Controls", "Tap to select, double-tap or flick UP to play, press-and-hold + drag left/right to sort your hand!"],
    ];
    return `
      <div class="modal-backdrop" id="rules-backdrop">
        <div class="modal-card" style="align-items:flex-start;">
          <div class="row between" style="width:100%;">
            <span class="section-label" style="font-size:15px;">How to Play</span>
            <button class="pill-btn" id="btn-close-rules">Close</button>
          </div>
          ${items.map(([t, b]) => `
            <div style="width:100%;background:rgba(255,255,255,0.08);border-radius:10px;padding:9px 11px;">
              <div style="font-size:13px;font-weight:800;color:var(--accent);">${t}</div>
              <div style="font-size:12px;line-height:1.45;margin-top:2px;">${b}</div>
            </div>
          `).join("")}
        </div>
      </div>
    `;
  }

  function escapeHtml(s) {
    return String(s || "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  }

  function roomMenu(room) {
    const host = room.hostId === room.viewerId;
    const row = p => `<div class="seat-item"><span>${escapeHtml(p.name)} ${p.id===room.hostId?"· Host":p.isAi?"· AI":p.connected===false?"· Offline":""}</span>
      ${host && p.id!==room.viewerId && !(p.isAi && room.inGame) ? `<button class="pill-btn remove" data-kick="${p.id}">Kick</button>` : ""}</div>`;
    return `<div class="modal-backdrop room-menu"><div class="modal-card">
      <div class="row between"><strong>Room ${room.roomCode}</strong><button class="pill-btn" id="close-room">Close</button></div>
      <div class="section-label">${room.seats.length} / 12 players · ${room.gameState?.config.deckCount||room.config.deckCount||"Auto"} decks</div>${room.seats.map(row).join("")}
      <div class="section-label">${room.watchers.length} watching · ${room.config.openHands?"Open":"Hidden"} hands</div>
      ${room.watchers.map(row).join("")}
      ${host && room.inGame ? '<button class="btn btn-ghost" id="back-all">Return everyone to lobby</button>' : ""}
      <button class="btn btn-danger" id="leave-room">Leave room</button>
    </div></div>`;
  }

  function bindEvents() {
    for(const mode of ["photo","sign","reel"])document.getElementById(mode)?.addEventListener("click",()=>cinema.watch(state.room.gameState.scene,mode))
    document.getElementById("review")?.addEventListener("click",()=>profiles.review(state.room.gameState.analysis))

    document.getElementById("watch-finish")?.addEventListener("click", () => tableAnimations.replay(state.room.gameState));
    const byId = (id) => document.getElementById(id);

    for (const id of ["room-menu","end-room","close-room"]) byId(id)?.addEventListener("click",()=>{
      state.showRoom = id!=="close-room"; render();
    });
    byId("back-all")?.addEventListener("click",()=>{
      if(confirm("End this game and return everyone to the lobby?")) {state.showRoom=false; send({type:"return_to_lobby"});}
    });
    byId("privacy")?.addEventListener("click",()=>send({type:"update_config",config:{openHands:!state.room.config.openHands}}));
    byId("take-seat")?.addEventListener("click",()=>send({type:"take_seat"}));
    document.querySelectorAll("[data-mode]").forEach(el=>el.onclick=()=>send({type:"update_config",config:{relayOrder:el.dataset.mode}}));
    document.querySelectorAll("[data-order]").forEach(el=>el.onclick=()=>{
      if(el.dataset.order==="transfer" && !confirm("Transfer captaincy to this teammate?"))return;
      send({type:"relay_order",action:el.dataset.order,team:Number(el.dataset.team),target:el.dataset.target});
    });
    byId("relay-deal")?.addEventListener("click",()=>send({type:"start_game"}));
    document.querySelectorAll("[data-lanes]").forEach(el=>el.onclick=()=>{state.lanes=!state.lanes;render()});
    byId("see-runner")?.addEventListener("click",()=>{state.seeRunner=!state.seeRunner;render()});
    document.querySelectorAll("[data-advice]").forEach(el=>el.onclick=()=>{
      const gs=state.room.gameState;
      if(!canSuggest(gs))return;
      const cid=el.dataset.advice;
      const current=gs.teamView.suggestions.find(h=>h.playerId===state.room.viewerId);
      send({type:"suggest_card",turn:gs.turnNumber,cardIds:current?.cardId===cid?[]:[cid]});
    });
    document.querySelectorAll("[data-shared]").forEach(el=>el.onclick=()=>send({type:"update_config",config:{sharedHands:el.dataset.shared==="on"}}));
    byId("toggle-hints")?.addEventListener("click",()=>send({type:"update_config",config:{suggestions:!state.room.config.suggestions}}));
    document.querySelectorAll("[data-decks]").forEach(el=>el.onclick=()=>send({type:"update_config",config:{deckCount:Number(el.dataset.decks)}}));
    document.querySelectorAll("[data-size]").forEach(el=>el.onclick=()=>send({type:"update_config",config:{teamSize:Number(el.dataset.size)}}));
    document.querySelectorAll("[data-kick]").forEach(el=>el.onclick=()=>{
      const room=state.room, targetId=el.dataset.kick;
      const p=[...room.seats,...room.watchers].find(p=>p.id===targetId);
      if(p && confirm("Remove "+p.name+" from this room?"+(room.gameState && room.seats.includes(p)?" A bot will take over their seat.":""))) send({type:"kick",targetId});
    });
    byId("btn-theme")?.addEventListener("click", () => {
      const idx = THEMES.findIndex(t => t.id === state.theme);
      state.theme = THEMES[(idx + 1) % THEMES.length].id;
      localStorage.setItem("bj_theme", state.theme);
      applyTheme();
      render();
    });

    byId("btn-fx")?.addEventListener("click", () => {
      state.fxEnabled = !state.fxEnabled;
      localStorage.setItem("bj_fx_enabled", String(state.fxEnabled));
      updateTensionOverlay();
      showToast(state.fxEnabled ? "✨ Table FX ON" : "Table FX OFF");
    });

    byId("btn-big-cards")?.addEventListener("click", () => {
      state.bigCards = !state.bigCards;
      localStorage.setItem("bj_big_cards", String(state.bigCards));
      applyTheme();
      render();
    });

    byId("btn-sound")?.addEventListener("click", () => {
      state.soundEnabled = !state.soundEnabled;
      window.soundFX.enabled = state.soundEnabled;
      arenaUI.syncVoice();
      render();
    });

    byId("btn-spectate-eye")?.addEventListener("click", () => {
      state.revealSpectatorCards = !state.revealSpectatorCards;
      render();
    });

    byId("btn-rules")?.addEventListener("click", () => { state.showRules = true; render(); });
    byId("btn-close-rules")?.addEventListener("click", () => { state.showRules = false; render(); });

    // Home events
    byId("input-name")?.addEventListener("input", (e) => {
      state.playerName = e.target.value;
      localStorage.setItem("bj_player_name", state.playerName);
    });
    byId("input-code")?.addEventListener("input", (e) => {
      state.joinCodeInput = e.target.value.toUpperCase();
    });
    byId("btn-create")?.addEventListener("click", () => {
      const name = (state.playerName || "Player 1").trim();
      localStorage.setItem("bj_player_name", name);
      send({ type: "create_room", playerId, name });
    });
    for(const id of ["btn-join","btn-watch"]) byId(id)?.addEventListener("click", () => {
      const code = state.joinCodeInput.trim().toUpperCase();
      if (!code) { showToast("Enter a room code!"); return; }
      const name = (state.playerName || "Player").trim();
      localStorage.setItem("bj_player_name", name);
      send({ type: "join_room", roomCode: code, playerId, name, watch:id==="btn-watch" });
    });

    // Lobby events
    for(const id of ["btn-leave","leave-room"]) byId(id)?.addEventListener("click",()=>{
      if(state.room.inGame && !confirm("Leave this game?"+(state.room.watching?"":" A bot will take over your seat.")))return;
      if(state.ws?.readyState===WebSocket.OPEN) send({type:"leave"});
      resetRoom();
    });
    byId("btn-copy-link")?.addEventListener("click", async (e) => {
      const url = e.currentTarget.dataset.url;
      try {
        if (navigator.share) {
          await navigator.share({ title: "Join my Blackjack table!", text: `Join room ${state.room.roomCode}`, url });
        } else {
          await navigator.clipboard.writeText(url);
          showToast("Invite link copied!");
        }
      } catch {
        showToast(`Share code: ${state.room.roomCode}`);
      }
    });
    byId("btn-add-bot")?.addEventListener("click", () => send({ type: "add_bot" }));
    byId("btn-rem-bot")?.addEventListener("click", () => send({ type: "remove_bot" }));
    byId("labRoom")?.addEventListener("click",()=>{state.showRoom=true;render()});
    byId("btn-start-game")?.addEventListener("click", () => send({ type: "start_game" }));

    document.querySelectorAll("[data-cfg-format]").forEach(el =>
      el.addEventListener("click", () => send({ type: "update_config", config: { matchFormat: el.dataset.cfgFormat } }))
    );
    document.querySelectorAll("[data-cfg-pts]").forEach(el =>
      el.addEventListener("click", () => send({ type: "update_config", config: { targetPoints: Number(el.dataset.cfgPts) } }))
    );
    document.querySelectorAll("[data-cfg-diff]").forEach(el =>
      el.addEventListener("click", () => send({ type: "update_config", config: { aiDifficulty: el.dataset.cfgDiff } }))
    );
    document.querySelectorAll("[data-cfg-speed]").forEach(el =>
      el.addEventListener("click", () => send({ type: "update_config", config: { gameSpeed: el.dataset.cfgSpeed } }))
    );
    byId("btn-no-assist")?.addEventListener("click", () =>
      send({ type: "update_config", config: { noAssist: !state.room.config.noAssist } })
    );
    byId("btn-special-powers")?.addEventListener("click", () =>
      send({ type: "update_config", config: { specialPowers: !state.room.config.specialPowers } })
    );
    byId("btn-team-mode")?.addEventListener("click", () =>
      send({ type: "update_config", config: { teamMode: !state.room.config.teamMode } })
    );
    byId("btn-shuffle-teams")?.addEventListener("click", () =>
      send({ type: "shuffle_teams" })
    );
    document.querySelectorAll("[data-cfg-timer]").forEach(el =>
      el.addEventListener("click", () => send({ type: "update_config", config: { turnTimerSeconds: Number(el.dataset.cfgTimer) } }))
    );
    byId("btn-set-timer")?.addEventListener("click", () => {
      const val = Number(byId("input-custom-timer")?.value || 0);
      if (val === 0) {
        send({ type: "update_config", config: { turnTimerSeconds: 0 } });
      } else {
        const clamped = Math.max(5, Math.min(120, Math.round(val)));
        send({ type: "update_config", config: { turnTimerSeconds: clamped } });
      }
    });

    // Table events
    const handleDraw = () => {
      const gs = state.room?.gameState;
      if (!gs) return;
      if (gs.pendingSkipCount > 0) sendTurnAction({ type: "accept_skip" });
      else sendTurnAction({ type: "draw_card" });
    };
    byId("btn-draw")?.addEventListener("click", handleDraw);
    if (!state.room?.watching) byId("pile-draw")?.addEventListener("click", handleDraw);

    byId("pile-discard")?.addEventListener("click", () => {
      state.showRecent = !state.showRecent;
      render();
      clearTimeout(recentTimer);
      if (state.showRecent) {
        recentTimer = setTimeout(() => { state.showRecent = false; render(); }, 4200);
      }
    });
    byId("recent-card")?.addEventListener("click", () => { state.showRecent = false; render(); });

    byId("btn-play")?.addEventListener("click", () => {
      if (!state.selectedIds.length) return;
      sendTurnAction({ type: "play_cards", cardIds: state.selectedIds, declareKnocking: state.knockArmed });
    });

    byId("btn-knock")?.addEventListener("click", () => {
      const gs = state.room?.gameState;
      if (!gs) return;
      if (gs.canKnockNow) {
        send({ type: "call_knocking" });
      } else {
        window.soundFX.playKnock();
        state.knockArmed = !state.knockArmed;
        render();
      }
    });

    byId("btn-sort")?.addEventListener("click", () => {
      state.sortBySuit = !state.sortBySuit;
      send({ type: "sort_hand", bySuit: state.sortBySuit });
    });

    byId("btn-react-toggle")?.addEventListener("click", () => {
      state.showReactionTray = !state.showReactionTray;
      render();
    });
    document.querySelectorAll("[data-react-emoji]").forEach(el =>
      el.addEventListener("click", () => {
        state.showReactionTray = false;
        send({ type: "send_reaction", emoji: el.dataset.reactEmoji });
      })
    );

    document.querySelectorAll("[data-pick-suit]").forEach(el =>
      el.addEventListener("click", () => send({ type: "choose_suit", suit: el.dataset.pickSuit }))
    );

    byId("btn-open-power")?.addEventListener("click", () => {
      state.showPowerModal = true;
      state.powerTargetId = null;
      state.powerCardId = null;
      state.powerSuit = null;
      render();
    });
    byId("btn-close-power")?.addEventListener("click", () => {
      state.showPowerModal = false;
      render();
    });
    document.querySelectorAll("[data-pw-target]").forEach(el =>
      el.addEventListener("click", () => { state.powerTargetId = el.dataset.pwTarget; render(); })
    );
    document.querySelectorAll("[data-pw-card]").forEach(el =>
      el.addEventListener("click", () => { state.powerCardId = el.dataset.pwCard; render(); })
    );
    document.querySelectorAll("[data-pw-suit]").forEach(el =>
      el.addEventListener("click", () => { state.powerSuit = el.dataset.pwSuit; render(); })
    );
    byId("btn-activate-power")?.addEventListener("click", () => {
      state.showPowerModal = false;
      sendTurnAction({
        type: "use_power",
        targetPlayerId: state.powerTargetId,
        cardId: state.powerCardId,
        suit: state.powerSuit,
      });
      render();
    });

    byId("btn-next-round")?.addEventListener("click", () => send({ type: "next_round" }));
    byId("btn-play-again")?.addEventListener("click", () => send({ type: state.room.config.matchFormat==="RELAY"?"return_to_lobby":"start_game" }));
    byId("btn-to-lobby")?.addEventListener("click", () => send({ type: "return_to_lobby" }));

    // Interactive hand cards: Tap, Double-Tap, Flick-Up to play, Hold+Drag to sort!
    const handCards = Array.from(document.querySelectorAll("#hand-inner .card[data-card-id]"));
    const handCount = handCards.length;
    const isLand = window.innerWidth > window.innerHeight && window.innerHeight <= 540;
    const cW = state.bigCards ? (isLand ? 68 : 92) : (isLand ? 56 : 72);
    const defStep = cW - (state.bigCards ? 22 : 18);
    const avW = Math.max(cW, window.innerWidth - 24);
    const nW = handCount <= 1 ? cW : cW + defStep * (handCount - 1);
    const curStepPx = (handCount > 1 && nW > avW)
      ? Math.max(state.bigCards ? 18 : 16, Math.min(defStep, (avW - cW) / (handCount - 1)))
      : defStep;

    handCards.forEach((el, idx) => {
      const cid = el.dataset.cardId;
      const gs = state.room.gameState;
      if (gs.config.sharedHands && gs.players[gs.currentPlayerIndex].id !== state.room.viewerId) {
        if (canSuggest(gs)) {
          el.classList.add("suggestible");
          el.onclick = () => {
            const current = gs.teamView.suggestions.find(h=>h.playerId===state.room.viewerId);
            send({type:"suggest_card", turn:gs.turnNumber, cardIds:current?.cardId===cid?[]:[cid]});
          };
        }
        return;
      }
      let startX = 0, startY = 0, longPressTimer = null;
      let isReordering = false, isFlicking = false, activePointerId = null;
      let slotCenters = [];
      let currentTargetIdx = idx;

      const blockTouchScroll = (e) => {
        if (isReordering || isFlicking) e.preventDefault();
      };

      const updateReorderVisuals = (clientX) => {
        const dx = clientX - startX;
        el.style.transform = `translate(${dx}px, -30px) scale(1.08)`;
        // Find closest slot center to finger X
        let bestIdx = idx;
        let bestDist = Infinity;
        for (let i = 0; i < slotCenters.length; i++) {
          const d = Math.abs(clientX - slotCenters[i]);
          if (d < bestDist) { bestDist = d; bestIdx = i; }
        }
        if (bestIdx !== currentTargetIdx) {
          currentTargetIdx = bestIdx;
          if (navigator.vibrate) navigator.vibrate(8);
          handCards.forEach((other, j) => {
            if (j === idx) return;
            if (idx < currentTargetIdx && j > idx && j <= currentTargetIdx) {
              other.style.transform = `translateX(${-curStepPx}px)`;
            } else if (idx > currentTargetIdx && j >= currentTargetIdx && j < idx) {
              other.style.transform = `translateX(${curStepPx}px)`;
            } else {
              other.style.transform = "";
            }
          });
        }
      };

      const isCurrentlyMyTurn = () => {
        const gs = state.room?.gameState;
        if (!gs || gs.phase !== "PLAYING" || gs.awaitingSuitChoice) return false;
        return gs.players[gs.currentPlayerIndex]?.id === state.room.viewerId;
      };

      const onWindowMove = (e) => {
        if (activePointerId !== e.pointerId) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (!isReordering && !isFlicking && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
          clearTimeout(longPressTimer);
          if (isCurrentlyMyTurn() && dy < -14 && Math.abs(dy) > Math.abs(dx)) {
            isFlicking = true;
          }
        }
        if (isReordering) {
          updateReorderVisuals(e.clientX);
        } else if (isFlicking) {
          el.style.transform = `translateY(${Math.min(0, dy - 14)}px) scale(1.05)`;
        }
      };

      const cleanupListeners = () => {
        clearTimeout(longPressTimer);
        window.removeEventListener("pointermove", onWindowMove);
        window.removeEventListener("pointerup", onWindowUp);
        window.removeEventListener("pointercancel", onWindowCancel);
        document.removeEventListener("touchmove", blockTouchScroll);
        el.classList.remove("dragging");
      };

      const onWindowUp = (e) => {
        if (activePointerId !== e.pointerId) return;
        activePointerId = null;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        const wasReordering = isReordering;
        const wasFlicking = isFlicking;
        const finalTarget = currentTargetIdx;
        isReordering = false;
        isFlicking = false;
        cleanupListeners();

        if (wasReordering) {
          if (finalTarget !== idx) {
            const me = state.room?.gameState?.players.find(p => p.id === state.room.viewerId);
            if (me) {
              const [moved] = me.hand.splice(idx, 1);
              me.hand.splice(finalTarget, 0, moved);
              send({ type: "reorder_hand", fromIndex: idx, toIndex: finalTarget });
            }
          }
          render();
          return;
        }

        if (wasFlicking) {
          if (dy <= -44 && isCurrentlyMyTurn()) {
            const toPlay = (state.selectedIds.includes(cid) && state.selectedIds.length > 1)
              ? state.selectedIds : [cid];
            sendTurnAction({ type: "play_cards", cardIds: toPlay, declareKnocking: state.knockArmed });
          } else {
            render();
          }
          return;
        }

        if (Math.abs(dx) < 12 && Math.abs(dy) < 12) {
          handleCardTap(cid);
        } else {
          render();
        }
      };

      const onWindowCancel = () => {
        if (activePointerId === null) return;
        activePointerId = null;
        isReordering = false;
        isFlicking = false;
        cleanupListeners();
        render();
      };

      el.addEventListener("contextmenu", (e) => e.preventDefault());

      el.addEventListener("pointerdown", (e) => {
        activePointerId = e.pointerId;
        startX = e.clientX;
        startY = e.clientY;
        isReordering = false;
        isFlicking = false;
        currentTargetIdx = idx;
        slotCenters = handCards.map(c => {
          const r = c.getBoundingClientRect();
          return r.left + r.width / 2;
        });

        window.addEventListener("pointermove", onWindowMove);
        window.addEventListener("pointerup", onWindowUp);
        window.addEventListener("pointercancel", onWindowCancel);
        document.addEventListener("touchmove", blockTouchScroll, { passive: false });

        longPressTimer = setTimeout(() => {
          isReordering = true;
          el.classList.add("dragging");
          el.style.transform = "translateY(-30px) scale(1.08)";
          el.style.zIndex = "30";
          window.soundFX.playFlick();
          if (navigator.vibrate) navigator.vibrate(15);
        }, 260);
      });
    });
  }

  function handleCardTap(cid) {
    const gs = state.room?.gameState;
    if (!gs || gs.phase !== "PLAYING" || gs.awaitingSuitChoice) return;
    const me = gs.players.find(p => p.id === state.room.viewerId);
    if (!me || gs.players[gs.currentPlayerIndex].id !== me.id) return;

    const now = Date.now();
    const isDouble = lastTapId === cid && (now - lastTapTime) <= 420;
    lastTapId = cid;
    lastTapTime = now;

    if (isDouble && state.selectedIds.length === 1 && state.selectedIds[0] === cid) {
      lastTapId = null;
      sendTurnAction({ type: "play_cards", cardIds: [cid], declareKnocking: state.knockArmed });
      return;
    }

    window.soundFX.playFlick();
    const handMap = Object.fromEntries(me.hand.map(c => [c.id, c]));
    if (state.selectedIds.includes(cid)) {
      const idx = state.selectedIds.indexOf(cid);
      const without = state.selectedIds.filter(id => id !== cid);
      state.selectedIds = (!without.length || canChainCards(without.map(id => handMap[id])))
        ? without : state.selectedIds.slice(0, idx);
    } else if (!state.selectedIds.length) {
      state.selectedIds = [cid];
    } else {
      const candidate = [...state.selectedIds, cid].map(id => handMap[id]);
      state.selectedIds = canChainCards(candidate) ? [...state.selectedIds, cid] : [cid];
    }
    if (gs.config.sharedHands || gs.config.matchFormat==="RELAY") send({type:"preview_cards", turn:gs.turnNumber, cardIds:state.selectedIds});
    render();
  }

  const labUI=window.createLab(send,escapeHtml);
  function render() {
    const root = document.getElementById("app");
    let html = "";
    if (!state.room) html = renderHome();
    else if (state.room.lab) html = '<div class="screen-scroll"><div class="labReturn"><h2>AI Arena</h2><button class="btn btn-primary" data-lab="open">Watch match</button><button class="btn btn-ghost" data-tv="panel">TV controls</button><button class="pill-btn" id="labRoom">Room & players</button></div></div>';
    else if (!state.room.inGame) html = renderLobby();
    else html = renderTable();

    if (state.showRoom && state.room) html += roomMenu(state.room);
    if (state.showRules) html += renderRulesModal();
    if (state.toast) html += `<div class="toast">${escapeHtml(state.toast)}</div>`;

    const handOffset = root.querySelector(".wide-hand")?.scrollLeft || 0;
    const scroll = root.querySelector(".screen-scroll")?.scrollTop || 0;
    const menuScroll = root.querySelector(".room-menu .modal-card")?.scrollTop || 0;
    root.innerHTML = html;
    if(handOffset && root.querySelector(".wide-hand"))root.querySelector(".wide-hand").scrollLeft=handOffset;
    arenaUI.paint();
    cinema.hold(state.room?.gameState);
    updateArcade();
    if (scroll && state.room) root.querySelector(".screen-scroll")?.scrollTo(0,scroll);
    if (menuScroll) root.querySelector(".room-menu .modal-card")?.scrollTo(0,menuScroll);
    updateTensionOverlay();
    bindEvents();
    if(!state.room) profiles.bind();
    paintTeamView();
    runPendingFx();
    tableAnimations.sync(state.room?.gameState, state.clockOffsetMs, state.fxEnabled, launchConfetti);
  }

  window.addEventListener("resize", () => { if (state.room?.inGame) render(); });
  render();
  profiles.init(user=>{
    if(user) state.playerName=user.username;
    if(!state.room)render();
  });
})();
