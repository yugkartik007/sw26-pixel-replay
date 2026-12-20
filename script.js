'use strict';

(function () {
  const SIZE = 16;
  const N = SIZE * SIZE;
  const ERASED = 'transparent';
  const BASE = '#FFFDF6';
  const SAVE_KEY = 'pixel-replay.v1';
  const REPLAY_MS = { 1: 80, 2: 35, 4: 12 };

  // guarded storage
  function loadSave() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const d = JSON.parse(raw);
      if (!d || !Array.isArray(d.board) || d.board.length !== N) return null;
      return d;
    } catch (err) { return null; }
  }
  function persist() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        board: board, undo: undoStack, replay: replayLog, speed: speed
      }));
    } catch (err) { /* storage unavailable */ }
  }

  // DOM refs
  const $ = (id) => document.getElementById(id);
  const els = {
    hud: $('hud'), board: $('board'), undo: $('undo'), redo: $('redo'),
    clearBoard: $('clear-board'), replay: $('replay'), exportPng: $('export-png'),
    replayProgress: $('replay-progress'), toasts: $('toast-region'),
    speeds: { 1: $('speed-1x'), 2: $('speed-2x'), 4: $('speed-4x') },
  };

  // state
  let board = new Array(N).fill(BASE);
  let undoStack = [];
  let redoStack = [];
  let replayLog = [];
  let speed = 1;
  let tool = 'paint';           // 'paint' | 'eraser' | 'fill'
  let color = '#FF4911';
  let activeSwatch = null;
  let painting = false;
  let strokeCache = new Map(); // i -> {from, to}
  let lastPaintedCell = -1;
  let replaying = false;
  let replayTimer = 0;
  let replayIndex = 0;
  let cursorIndex = 0;

  // board build
  const cells = [];
  function buildBoard() {
    const frag = document.createDocumentFragment();
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const i = r * SIZE + c;
        const cell = document.createElement('div');
        cell.className = 'cell';
        cell.dataset.index = String(i);
        cell.setAttribute('role', 'gridcell');
        cell.setAttribute('aria-label', 'Row ' + (r + 1) + ', column ' + (c + 1));
        frag.appendChild(cell);
        cells[i] = cell;
      }
    }
    els.board.appendChild(frag);
    paintAll();
  }

  function blitCell(i, col, syncBoard) {
    if (syncBoard) board[i] = (col === ERASED) ? BASE : col;
    const cell = cells[i];
    cell.style.background = col === ERASED ? 'transparent' : col;
    const filled = col !== BASE && col !== ERASED;
    cell.classList.toggle('filled', filled);
    const label = 'Row ' + (Math.floor(i / SIZE) + 1) + ', column ' + (i % SIZE + 1);
    cell.setAttribute('aria-label', filled ? label + ', ' + col : label);
  }
  function paintCell(i, col) {
    board[i] = (col === ERASED) ? BASE : col;
    blitCell(i, board[i], false);
  }
  function paintAll() {
    for (let i = 0; i < N; i++) blitCell(i, board[i], false);
  }

  // paint core
  function applyPaint(i, to) {
    const eff = (tool === 'eraser') ? ERASED : to;
    if (strokeCache.has(i)) return;           // revisit: keep first-seen `from`
    strokeCache.set(i, { from: board[i], to: eff }); // capture BEFORE painting
    if (board[i] !== eff) {
      paintCell(i, eff);
      cells[i].classList.add('just-painted');
      lastPaintedCell = i;
    }
  }

  /** Shared commit path: push one undoable stroke + append to the replay log. */
  function commitEntries(stroke) {
    if (!stroke.length) return;
    const logEntries = stroke.map(function (s) { return { i: s.i, to: s.to }; });
    undoStack.push({ cells: stroke, logEntries: logEntries });
    redoStack = [];                            // new edit clears the redo branch
    for (const e of logEntries) replayLog.push(e);
    updateHud();
    persist();
  }

  function commitStroke() {
    const stroke = [];
    strokeCache.forEach(function (entry, i) {
      if (entry.from !== entry.to) stroke.push({ i: i, from: entry.from, to: entry.to });
    });
    strokeCache = new Map();
    commitEntries(stroke);
  }

  function undo() {
    if (replaying) return;
    const action = undoStack.pop();
    if (!action) { toast('NOTHING TO UNDO.', 'info'); return; }
    redoStack.push(action);
    for (let k = action.cells.length - 1; k >= 0; k--) {
      const s = action.cells[k];
      paintCell(s.i, s.from);
    }
    // roll the replay log tail back by this stroke's entries
    replayLog.length = Math.max(0, replayLog.length - (action.logEntries ? action.logEntries.length : action.cells.length));
    updateHud();
    persist();
  }

  function redo() {
    if (replaying) return;
    const action = redoStack.pop();
    if (!action) { toast('NOTHING TO REDO.', 'info'); return; }
    undoStack.push(action);
    for (const s of action.cells) paintCell(s.i, s.to);
    const logEntries = action.logEntries || action.cells.map(function (s) { return { i: s.i, to: s.to }; });
    for (const e of logEntries) replayLog.push(e);
    updateHud();
    persist();
  }

  // flood fill (bonus)
  function floodFill(i) {
    const target = board[i];
    const fill = color;
    if (target === fill) return;
    const seen = new Set([i]);
    const queue = [i];
    const stroke = [];
    while (queue.length) {
      const cur = queue.pop();
      if (board[cur] !== target) continue;
      paintCell(cur, fill);
      stroke.push({ i: cur, from: target, to: fill });
      const r = Math.floor(cur / SIZE), c = cur % SIZE;
      const neighbors = [
        r > 0 ? cur - SIZE : -1,
        r < SIZE - 1 ? cur + SIZE : -1,
        c > 0 ? cur - 1 : -1,
        c < SIZE - 1 ? cur + 1 : -1,
      ];
      for (const nb of neighbors) {
        if (nb >= 0 && !seen.has(nb) && board[nb] === target) {
          seen.add(nb);
          queue.push(nb);
        }
      }
    }
    commitEntries(stroke);
  }

  // pointer pipeline (ONE delegated set of listeners)
  function indexFromEvent(ev) {
    const rect = els.board.getBoundingClientRect();
    if (ev.clientX < rect.left || ev.clientX >= rect.right ||
        ev.clientY < rect.top || ev.clientY >= rect.bottom) return -1;
    const c = Math.min(SIZE - 1, Math.max(0, Math.floor((ev.clientX - rect.left) / rect.width * SIZE)));
    const r = Math.min(SIZE - 1, Math.max(0, Math.floor((ev.clientY - rect.top) / rect.height * SIZE)));
    return r * SIZE + c;
  }

  function onPointerDown(ev) {
    if (replaying) return;
    if (ev.button !== undefined && ev.button !== 0) return;
    const i = indexFromEvent(ev);
    if (i < 0) return;
    cursorIndex = i;
    setCursorVisual();
    if (cells[i]) cells[i].focus({ preventScroll: true });
    if (tool === 'fill') {
      floodFill(i);
      return;
    }
    painting = true;
    strokeCache = new Map();
    if (els.board.setPointerCapture) els.board.setPointerCapture(ev.pointerId);
    applyPaint(i, color);
    ev.preventDefault();
  }

  function onPointerMove(ev) {
    els.board.classList.remove('keyboard-nav');
    if (!painting || replaying || tool === 'fill') return;
    const i = indexFromEvent(ev);
    if (i < 0) return;           // released outside the grid: stop cleanly
    cursorIndex = i;
    applyPaint(i, color);
  }

  function onPointerUp() {
    if (!painting) return;
    painting = false;
    commitStroke();
  }
  function onPointerCancel() {
    if (!painting) return;
    painting = false;
    commitStroke();
  }

  // replay
  function startReplay() {
    if (replaying) { stopReplay(true); return; } // early stop = cancel & restore
    if (replayLog.length === 0) { toast('NOTHING TO REPLAY YET.', 'info'); return; }
    replaying = true;
    replayIndex = 0;
    for (let i = 0; i < N; i++) blitCell(i, BASE, false); // visual-only blank
    els.board.classList.add('replaying');
    els.replay.textContent = '■ STOP';
    lockControls(true);
    updateHud();
    tickOnce();
  }
  /** Each reschedule re-reads `speed`, so 1×→4× mid-replay takes effect now. */
  function tickOnce() {
    if (!replaying) return;
    const step = REPLAY_MS[speed] || REPLAY_MS[1];
    replayTimer = window.setTimeout(function () {
      if (!replaying) return;
      if (replayIndex < replayLog.length) {
        blitCell(replayLog[replayIndex].i, replayLog[replayIndex].to, false);
        replayIndex += 1;
        setReplayProgress(replayIndex / replayLog.length);
        tickOnce();
      } else {
        finishReplay();
      }
    }, step);
  }
  function stopReplay(cancel) {
    window.clearTimeout(replayTimer);
    replaying = false;
    els.board.classList.remove('replaying');
    els.replay.textContent = '▶ REPLAY';
    lockControls(false);
    setReplayProgress(cancel ? 0 : 1);
    if (cancel) {
      // replay blits are visual-only: board[] still holds the live artwork
      for (let i = 0; i < N; i++) paintCell(i, board[i]);
      toast('REPLAY CANCELLED — BOARD RESTORED.', 'info');
    } else {
      toast('REPLAY COMPLETE.', 'info');
    }
    updateHud();
  }
  function finishReplay() { stopReplay(false); }

  function setReplayProgress(p) {
    if (els.replayProgress) els.replayProgress.style.width = Math.round(p * 100) + '%';
  }
  function lockControls(on) {
    // Only UNDO/REDO lock during replay — Clear stays live so the user can
    // cancel-and-restore mid-replay; export still reads the real board[] state.
    els.undo.disabled = on;
    els.redo.disabled = on;
  }

  function setSpeed(s) {
    speed = s;
    for (const k in els.speeds) {
      els.speeds[k].classList.toggle('active', Number(k) === s);
      els.speeds[k].setAttribute('aria-pressed', String(Number(k) === s));
    }
    persist();
    updateHud(); // keep the "REPLAY n×" banner live when changed mid-replay
  }

  // clear board
  function clearBoard() {
    if (replaying) { stopReplay(true); return; } // cancel replay, keep artwork
    const stroke = [];
    for (let i = 0; i < N; i++) {
      if (board[i] !== BASE) stroke.push({ i: i, from: board[i], to: BASE });
    }
    for (let i = 0; i < N; i++) paintCell(i, BASE);
    commitEntries(stroke); // undoable + appended to replay log
    setReplayProgress(0);
    updateHud();
    persist();
    toast('BOARD CLEARED.', 'info');
  }

  // export PNG (bonus)
  function exportPng() {
    const canvas = document.createElement('canvas');
    canvas.width = SIZE * 16;
    canvas.height = SIZE * 16;
    const ctx = canvas.getContext('2d');
    if (!ctx) { toast('EXPORT UNAVAILABLE IN THIS BROWSER.', 'error'); return; }
    for (let i = 0; i < N; i++) {
      const col = board[i] === ERASED ? 'rgba(0,0,0,0)' : board[i];
      ctx.fillStyle = col;
      ctx.fillRect((i % SIZE) * 16, Math.floor(i / SIZE) * 16, 16, 16);
    }
    const link = document.createElement('a');
    link.download = 'pixel-replay.png';
    link.href = canvas.toDataURL('image/png');
    document.body.appendChild(link);
    link.click();
    link.remove();
    toast('PNG EXPORTED.', 'info');
  }

  // HUD + toasts
  function updateHud() {
    if (!els.hud) return;
    const painted = board.filter(function (c) { return c !== BASE; }).length;
    els.hud.textContent = SIZE + ' × ' + SIZE + ' · ' + painted + '/' + N + ' PAINTED' +
      (replaying ? ' · REPLAY ' + speed + '×' : ' · READY');
  }
  function toast(msg, kind) {
    if (!els.toasts) return;
    const t = document.createElement('div');
    t.className = 'toast' + (kind ? ' ' + kind : '');
    t.textContent = msg;
    els.toasts.appendChild(t);
    window.setTimeout(function () { if (t.parentNode) t.remove(); }, 3200);
  }

  // keyboard: cell cursor + shortcuts
  function moveCursor(dr, dc) {
    els.board.classList.add('keyboard-nav');
    const r = Math.floor(cursorIndex / SIZE), c = cursorIndex % SIZE;
    cursorIndex = (Math.min(SIZE - 1, Math.max(0, r + dr)) * SIZE +
                   Math.min(SIZE - 1, Math.max(0, c + dc)));
    setCursorVisual();
    const cell = cells[cursorIndex];
    if (cell) cell.focus();
  }
  function setCursorVisual() {
    for (let i = 0; i < N; i++) cells[i].classList.remove('cursor-cell');
    const cell = cells[cursorIndex];
    if (cell) cell.classList.add('cursor-cell');
  }

  function onBoardKeydown(ev) {
    const k = ev.key;
    if (ev.ctrlKey || ev.metaKey) {
      if (k === 'z' || k === 'Z') { ev.preventDefault(); undo(); return; }
      if (k === 'y' || k === 'Y') { ev.preventDefault(); redo(); return; }
    }
    if (replaying) return;
    switch (k) {
      case 'ArrowUp': ev.preventDefault(); moveCursor(-1, 0); break;
      case 'ArrowDown': ev.preventDefault(); moveCursor(1, 0); break;
      case 'ArrowLeft': ev.preventDefault(); moveCursor(0, -1); break;
      case 'ArrowRight': ev.preventDefault(); moveCursor(0, 1); break;
      case ' ':
      case 'Enter':
        ev.preventDefault();
        if (tool === 'fill') { floodFill(cursorIndex); }
        else {
          strokeCache = new Map();
          applyPaint(cursorIndex, color);
          commitStroke();
        }
        break;
      case 'Delete':
      case 'Backspace':
        ev.preventDefault();
        strokeCache = new Map();
        applyPaint(cursorIndex, ERASED);
        commitStroke();
        break;
      default:
        break;
    }
  }

  // tool + swatch wiring
  function setTool(t) {
    tool = t;
    $('tool-paint').classList.toggle('active', t === 'paint');
    $('tool-paint').setAttribute('aria-pressed', String(t === 'paint'));
    $('tool-eraser').classList.toggle('active', t === 'eraser');
    $('tool-eraser').setAttribute('aria-pressed', String(t === 'eraser'));
    $('tool-fill').classList.toggle('active', t === 'fill');
    $('tool-fill').setAttribute('aria-pressed', String(t === 'fill'));
    els.board.style.cursor = t === 'fill' ? 'cell' : 'crosshair';
  }

  function selectColor(c, swatchEl) {
    color = c;
    if (activeSwatch) activeSwatch.classList.remove('active');
    if (swatchEl) { activeSwatch = swatchEl; swatchEl.classList.add('active'); }
  }

  // boot
  function boot() {
    buildBoard();

    const saved = loadSave();
    if (saved) {
      board = saved.board.slice(0, N);
      while (board.length < N) board.push(BASE);
      undoStack = (Array.isArray(saved.undo) ? saved.undo : []).map(function (a) {
        if (a && !Array.isArray(a.logEntries)) {
          a.logEntries = (a.cells || []).map(function (s) { return { i: s.i, to: s.to }; });
        }
        return a;
      });
      replayLog = Array.isArray(saved.replay) ? saved.replay : [];
      if (saved.speed && REPLAY_MS[saved.speed]) speed = saved.speed;
      paintAll();
    }
    setSpeed(speed);
    setTool('paint');

    // swatches (event delegation on the palette group)
    const swatchGroup = document.querySelector('.tool-group[aria-label="Swatch palette"]');
    if (swatchGroup) {
      swatchGroup.addEventListener('click', function (ev) {
        const btn = ev.target.closest('.swatch');
        if (!btn) return;
        if (btn.classList.contains('custom')) {
          const input = btn.querySelector('input');
          selectColor(input ? input.value : color, btn);
        } else {
          selectColor(btn.dataset.color || color, btn);
        }
      });
    }
    const customInput = $('custom-color');
    if (customInput) customInput.addEventListener('input', function (ev) {
      selectColor(ev.target.value, customInput.closest('.swatch'));
    });

    $('tool-paint').addEventListener('click', function () { setTool('paint'); });
    $('tool-eraser').addEventListener('click', function () { setTool('eraser'); });
    $('tool-fill').addEventListener('click', function () { setTool('fill'); });

    els.undo.addEventListener('click', undo);
    els.redo.addEventListener('click', redo);
    els.clearBoard.addEventListener('click', clearBoard);
    els.replay.addEventListener('click', startReplay);
    els.exportPng.addEventListener('click', function (ev) { ev.preventDefault(); exportPng(); });
    for (const s of [1, 2, 4]) els.speeds[s].addEventListener('click', function () { setSpeed(s); });

    // pointer pipeline — delegated on the board
    els.board.addEventListener('pointerdown', onPointerDown);
    els.board.addEventListener('pointermove', onPointerMove);
    els.board.addEventListener('pointerup', onPointerUp);
    els.board.addEventListener('pointercancel', onPointerCancel);
    els.board.addEventListener('lostpointercapture', onPointerUp);

    // global keyboard shortcuts
    document.addEventListener('keydown', function (ev) {
      if (ev.ctrlKey || ev.metaKey) {
        if (ev.key === 'z' || ev.key === 'Z') { ev.preventDefault(); undo(); return; }
        if (ev.key === 'y' || ev.key === 'Y') { ev.preventDefault(); redo(); return; }
      }
      if (ev.target && els.board.contains(ev.target)) return; // handled by onBoardKeydown
      const tag = ev.target && ev.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown' || ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
        onBoardKeydown(ev);
      } else if ((ev.key === ' ' || ev.key === 'Enter' || ev.key === 'Delete' || ev.key === 'Backspace') && tag !== 'BUTTON' && tag !== 'A') {
        onBoardKeydown(ev);
      }
    });
    els.board.addEventListener('keydown', onBoardKeydown);

    updateHud();
    setCursorVisual();
    if (cells[0]) cells[0].tabIndex = 0;

    // Theme switch + morphing subtitle
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const morphEl = $('brand-morph');
    if (morphEl && !reduced) {
      const phrases = ['16×16 Pixel Studio', 'Stroke-grouped undo & redo', 'Time-lapse replay engine'];
      let pi = 0;
      window.setInterval(function () {
        morphEl.classList.add('is-morphing');
        window.setTimeout(function () {
          pi = (pi + 1) % phrases.length;
          morphEl.textContent = phrases[pi];
          morphEl.classList.remove('is-morphing');
        }, 350);
      }, 3600);
    }
    const themeBtn = $('theme-toggle');
    function applyTheme(dark) {
      document.documentElement.dataset.theme = dark ? 'dark' : '';
      if (themeBtn) themeBtn.setAttribute('aria-checked', String(dark));
      try { localStorage.setItem('pixel-replay.theme.v1', dark ? 'dark' : 'light'); } catch (e) {}
    }
    try { if (localStorage.getItem('pixel-replay.theme.v1') === 'dark') applyTheme(true); } catch (e) {}
    if (themeBtn) {
      themeBtn.addEventListener('click', function () {
        const dark = document.documentElement.dataset.theme !== 'dark';
        if (document.startViewTransition && !reduced) document.startViewTransition(function () { applyTheme(dark); });
        else applyTheme(dark);
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
