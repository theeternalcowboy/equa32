(function () {
  'use strict';

  const COLS = 8;
  const ROWS = 32;
  const RISE_INTERVAL_MS = 3000;
  const STARTER_ROWS = 4;
  const COMBO_WINDOW_MS = 14000;
  const BEST_KEY = 'equa32_best_score_v1';
  const MUTE_KEY = 'equa32_muted_v1';

  const { DISPLAY_SYMBOLS, evaluateRow, calculateScore } = window.EquationEngine;
  const sfx = new window.SoundFX();

  const SIGN_CLASS = {
    '+': 'sign-add',
    '-': 'sign-sub',
    '*': 'sign-mul',
    '/': 'sign-div',
    '=': 'sign-eq'
  };

  // DOM References
  const el = {
    boardFrame: document.getElementById('boardFrame'),
    boardViewport: document.getElementById('boardViewport'),
    rowRuler: document.getElementById('rowRuler'),
    emptyGrid: document.getElementById('emptyGrid'),
    rowsLayer: document.getElementById('rowsLayer'),
    fxLayer: document.getElementById('fxLayer'),
    riseRailFill: document.getElementById('riseRailFill'),
    signDock: document.getElementById('signDock'),
    dragGhost: document.getElementById('dragGhost'),
    toast: document.getElementById('toast'),

    startOverlay: document.getElementById('startOverlay'),
    pauseOverlay: document.getElementById('pauseOverlay'),
    gameOverOverlay: document.getElementById('gameOverOverlay'),

    btnStart: document.getElementById('btnStart'),
    btnResume: document.getElementById('btnResume'),
    btnPauseRestart: document.getElementById('btnPauseRestart'),
    btnPlayAgain: document.getElementById('btnPlayAgain'),
    btnPause: document.getElementById('btnPause'),
    btnRestart: document.getElementById('btnRestart'),
    btnMute: document.getElementById('btnMute'),
    btnPushRow: document.getElementById('btnPushRow'),
    btnClearSigns: document.getElementById('btnClearSigns'),

    iconSoundOn: document.getElementById('iconSoundOn'),
    iconSoundOff: document.getElementById('iconSoundOff'),
    iconPause: document.getElementById('iconPause'),
    iconPlay: document.getElementById('iconPlay'),

    scoreValue: document.getElementById('scoreValue'),
    bestValue: document.getElementById('bestValue'),
    clearedValue: document.getElementById('clearedValue'),
    stackValue: document.getElementById('stackValue'),
    comboPill: document.getElementById('comboPill'),
    timerNum: document.getElementById('timerNum'),
    timerBar: document.getElementById('timerBar'),
    feedList: document.getElementById('feedList'),

    finalScore: document.getElementById('finalScore'),
    finalBest: document.getElementById('finalBest'),
    finalCleared: document.getElementById('finalCleared'),
    finalLongest: document.getElementById('finalLongest'),

    mScore: document.getElementById('mScore'),
    mCleared: document.getElementById('mCleared'),
    mStack: document.getElementById('mStack'),
    mTimer: document.getElementById('mTimer')
  };

  // Game State
  const state = {
    status: 'idle', // 'idle' | 'playing' | 'paused' | 'gameover'
    rows: [], // ordered bottom (0) -> top (rows.length - 1)
    nextRowId: 1,
    riseElapsed: 0,
    score: 0,
    bestScore: loadNumber(BEST_KEY, 0),
    cleared: 0,
    combo: 0,
    lastClearTime: 0,
    longestEq: null,
    feed: [],
    selectedPaletteSign: null,
    drag: null,
    lastFrameTime: 0,
    rafId: null,
    toastTimer: null
  };

  function loadNumber(key, fallback) {
    try {
      const v = Number(localStorage.getItem(key));
      return Number.isFinite(v) && v >= 0 ? v : fallback;
    } catch {
      return fallback;
    }
  }

  function saveValue(key, value) {
    try {
      localStorage.setItem(key, String(value));
    } catch {
      // ignore storage errors
    }
  }

  // Initialize static background grid & row ruler (1 to 32)
  function initBoardChrome() {
    const rulerFrag = document.createDocumentFragment();
    for (let visualRow = ROWS; visualRow >= 1; visualRow--) {
      const tick = document.createElement('div');
      tick.className = 'ruler-tick';
      if (visualRow === 1 || visualRow === 8 || visualRow === 16 || visualRow === 24 || visualRow === 32) {
        tick.classList.add('is-major');
        tick.textContent = String(visualRow);
      } else if (visualRow % 4 === 0) {
        tick.textContent = String(visualRow);
      }
      if (visualRow >= 25) tick.classList.add('is-danger');
      rulerFrag.appendChild(tick);
    }
    el.rowRuler.appendChild(rulerFrag);

    const gridFrag = document.createDocumentFragment();
    for (let i = 0; i < ROWS * COLS; i++) {
      const cell = document.createElement('div');
      cell.className = 'empty-cell';
      gridFrag.appendChild(cell);
    }
    el.emptyGrid.appendChild(gridFrag);

    // Load mute preference
    const muted = loadNumber(MUTE_KEY, 0) === 1;
    sfx.setMuted(muted);
    updateMuteUI();
  }

  function getRowHeight() {
    return el.boardViewport.clientHeight / ROWS;
  }

  function activeRowCount() {
    let c = 0;
    for (const r of state.rows) {
      if (!r.clearing) c++;
    }
    return c;
  }

  function randomDigits() {
    const arr = new Array(COLS);
    for (let i = 0; i < COLS; i++) {
      arr[i] = Math.floor(Math.random() * 10);
    }
    return arr;
  }

  function createRowElement(row) {
    const rowEl = document.createElement('div');
    rowEl.className = row.alt ? 'board-row is-alt' : 'board-row';
    rowEl.dataset.rowId = String(row.id);

    const inner = document.createElement('div');
    inner.className = 'board-row-inner';

    row.tileEls = [];
    for (let c = 0; c < COLS; c++) {
      const tile = document.createElement('div');
      tile.className = 'tile';
      tile.textContent = String(row.digits[c]);
      inner.appendChild(tile);
      row.tileEls.push(tile);
    }

    row.gapEls = [];
    for (let g = 0; g < COLS - 1; g++) {
      const slot = document.createElement('div');
      slot.className = 'gap-slot';
      slot.dataset.rowId = String(row.id);
      slot.dataset.gap = String(g);
      slot.style.left = `calc(2px + (100% - 4px) * ${(g + 1) / COLS})`;

      const indicator = document.createElement('div');
      indicator.className = 'gap-indicator';
      slot.appendChild(indicator);

      slot.addEventListener('pointerdown', (e) => {
        if (state.status !== 'playing') return;
        // Click-to-stamp if user selected a palette sign
        if (e.button === 0 && state.selectedPaletteSign && !row.signs[g] && !row.clearing) {
          e.preventDefault();
          e.stopPropagation();
          placeSign(row, g, state.selectedPaletteSign);
        }
      });

      inner.appendChild(slot);
      row.gapEls.push(slot);
    }

    rowEl.appendChild(inner);
    row.el = rowEl;
    return rowEl;
  }

  function renderPlacedSign(row, gapIndex) {
    const slot = row.gapEls[gapIndex];
    if (!slot) return;
    const existing = slot.querySelector('.placed-sign');
    if (existing) existing.remove();

    const sign = row.signs[gapIndex];
    if (!sign) return;

    const chip = document.createElement('div');
    chip.className = `placed-sign ${SIGN_CLASS[sign]}`;
    chip.textContent = DISPLAY_SYMBOLS[sign];
    chip.title = 'Drag to move · Drag off board or right-click to remove';
    chip.dataset.rowId = String(row.id);
    chip.dataset.gap = String(gapIndex);

    chip.addEventListener('pointerdown', (e) => {
      if (state.status !== 'playing' || row.clearing) return;
      if (e.button === 2) return; // handled by contextmenu
      e.preventDefault();
      e.stopPropagation();
      startDrag({
        pointerId: e.pointerId,
        sign,
        sourceType: 'board',
        sourceRowId: row.id,
        sourceGap: gapIndex,
        sourceChip: chip,
        startX: e.clientX,
        startY: e.clientY
      });
    });

    chip.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (state.status !== 'playing' || row.clearing) return;
      removeSign(row, gapIndex, e.clientX, e.clientY);
    });

    slot.appendChild(chip);
  }

  function positionRows() {
    for (let i = 0; i < state.rows.length; i++) {
      const row = state.rows[i];
      const visualFromTop = ROWS - 1 - i;
      const yExpr = `calc(${visualFromTop} * var(--row-h))`;
      row.visualIndex = i;
      row.el.style.setProperty('--target-y', yExpr);
      row.el.style.transform = `translateY(${yExpr})`;
    }
    updateStackUI();
    if (state.drag && state.drag.active) {
      updateDragTarget(state.drag.lastX, state.drag.lastY);
    }
  }

  function addNewRow({ animate = true, silent = false } = {}) {
    if (activeRowCount() >= ROWS) {
      triggerGameOver();
      return false;
    }

    const id = state.nextRowId++;
    const row = {
      id,
      digits: randomDigits(),
      signs: new Array(COLS - 1).fill(null),
      alt: id % 2 === 1,
      clearing: false,
      feedbackTimer: null,
      el: null,
      tileEls: [],
      gapEls: []
    };

    const rowEl = createRowElement(row);
    if (animate) {
      rowEl.classList.add('is-rising');
      setTimeout(() => rowEl.classList.remove('is-rising'), 280);
    }

    // Insert at bottom (index 0); existing rows automatically shift up 1
    state.rows.unshift(row);
    el.rowsLayer.appendChild(rowEl);
    positionRows();

    if (!silent) {
      const count = activeRowCount();
      sfx.rise(count >= 24);
    }

    // Check if player hit full capacity after rising
    if (activeRowCount() >= ROWS) {
      // Allow a brief tense moment on row 32 (one more 3s cycle before game over),
      // so the board visually shows row 32 and only overflows when the next row tries to rise!
      showToast('Row 32 reached! Clear a row before the next rise!', 2200);
    }

    return true;
  }

  function clearRowFeedback(row) {
    if (row.feedbackTimer) {
      clearTimeout(row.feedbackTimer);
      row.feedbackTimer = null;
    }
    row.el.classList.remove('is-invalid', 'is-validating');
    for (const t of row.tileEls) {
      t.classList.remove('is-eq-valid', 'is-eq-invalid', 'is-eq-needs-op');
    }
  }

  function spawnCallout(rowIndex, text, variant) {
    const badge = document.createElement('div');
    badge.className = `callout-badge is-${variant}`;
    badge.textContent = text;
    badge.style.top = `calc(${Math.max(1, ROWS - 1 - rowIndex + 0.5)} * var(--row-h))`;
    el.fxLayer.appendChild(badge);
    setTimeout(() => badge.remove(), 980);
  }

  function spawnPoof(x, y) {
    const p = document.createElement('div');
    p.className = 'poof';
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 280);
  }

  function showToast(msg, ms = 1800) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      el.toast.hidden = true;
    }, ms);
  }

  function placeSign(row, gapIndex, sign) {
    if (!row || row.clearing) return;
    row.signs[gapIndex] = sign;
    renderPlacedSign(row, gapIndex);
    sfx.snap();
    checkRow(row);
  }

  function removeSign(row, gapIndex, fxX, fxY) {
    if (!row || row.clearing || !row.signs[gapIndex]) return;
    row.signs[gapIndex] = null;
    renderPlacedSign(row, gapIndex);
    clearRowFeedback(row);
    sfx.remove();
    if (fxX !== undefined && fxY !== undefined) spawnPoof(fxX, fxY);
    // Re-check in case removing a stray sign leaves a valid equation!
    checkRow(row, { quietInvalid: true });
  }

  function checkRow(row, { quietInvalid = false } = {}) {
    if (!row || row.clearing) return;
    clearRowFeedback(row);

    const res = evaluateRow(row.digits, row.signs);
    if (res.status === 'none') return;

    const rowIdx = state.rows.indexOf(row);

    if (res.status === 'valid') {
      row.clearing = true;
      row.el.classList.add('is-validating');
      for (let i = res.start; i <= res.end; i++) {
        row.tileEls[i].classList.add('is-eq-valid');
      }

      const now = performance.now();
      if (state.lastClearTime && now - state.lastClearTime <= COMBO_WINDOW_MS) {
        state.combo++;
      } else {
        state.combo = 1;
      }
      state.lastClearTime = now;

      const scoring = calculateScore(res, state.combo, rowIdx, ROWS);
      state.score += scoring.points;
      state.cleared++;
      if (state.score > state.bestScore) {
        state.bestScore = state.score;
        saveValue(BEST_KEY, state.bestScore);
      }

      if (!state.longestEq || res.digitCount > state.longestEq.digitCount) {
        state.longestEq = { text: res.text, digitCount: res.digitCount };
      }

      const comboPrefix = scoring.multiplier > 1 ? `×${scoring.multiplier} ` : '';
      spawnCallout(rowIdx, `${comboPrefix}${res.text}  +${scoring.points}`, 'valid');
      sfx.clear(state.combo);

      // Update recent feed
      state.feed.unshift({ text: res.text, pts: scoring.points, mult: scoring.multiplier });
      if (state.feed.length > 8) state.feed.pop();
      updateHUD();

      // Short emerald highlight beat, then smooth collapse & cascade
      setTimeout(() => {
        row.el.classList.add('is-clearing');
      }, 170);

      setTimeout(() => {
        const idx = state.rows.indexOf(row);
        if (idx !== -1) {
          state.rows.splice(idx, 1);
        }
        row.el.remove();
        positionRows();
      }, 540);
      return;
    }

    if (res.status === 'needs_op') {
      if (quietInvalid) return;
      for (let i = res.start; i <= res.end; i++) {
        row.tileEls[i].classList.add('is-eq-needs-op');
      }
      spawnCallout(rowIdx, 'Use + − × or ÷ too', 'warn');
      row.feedbackTimer = setTimeout(() => clearRowFeedback(row), 1150);
      return;
    }

    if (res.status === 'invalid') {
      if (quietInvalid) return;
      for (let i = res.start; i <= res.end; i++) {
        row.tileEls[i].classList.add('is-eq-invalid');
      }
      // Re-trigger shake animation cleanly
      void row.el.offsetWidth;
      row.el.classList.add('is-invalid');
      sfx.invalid();

      let label = `${res.text}  ✗`;
      if (res.reason === 'div0') {
        label = 'Cannot divide by 0';
      } else if (res.sideValues && res.sideValues.length === 2) {
        label = `${res.sideValues[0]} ≠ ${res.sideValues[1]}`;
      }
      spawnCallout(rowIdx, label, 'invalid');
      row.feedbackTimer = setTimeout(() => clearRowFeedback(row), 900);
    }
  }

  // ============ DRAG & DROP (Pointer Events) ============
  let highlightedRowEl = null;
  let highlightedGapEl = null;

  function clearDropHighlight() {
    if (highlightedRowEl) {
      highlightedRowEl.classList.remove('is-target-row');
      highlightedRowEl = null;
    }
    if (highlightedGapEl) {
      highlightedGapEl.classList.remove('is-snap-active');
      highlightedGapEl = null;
    }
  }

  function findDropTarget(clientX, clientY) {
    const rect = el.boardViewport.getBoundingClientRect();
    const padX = 24;
    const padY = 14;
    if (
      clientX < rect.left - padX ||
      clientX > rect.right + padX ||
      clientY < rect.top - padY ||
      clientY > rect.bottom + padY
    ) {
      return null;
    }

    const rowH = rect.height / ROWS;
    const cellW = (rect.width - 4) / COLS;

    // Pick closest non-clearing row vertically within generous tolerance
    let bestRow = null;
    let bestRowDist = rowH * 0.9;
    for (let i = 0; i < state.rows.length; i++) {
      const row = state.rows[i];
      if (row.clearing) continue;
      const centerY = rect.top + (ROWS - 1 - i + 0.5) * rowH;
      const dist = Math.abs(clientY - centerY);
      if (dist < bestRowDist) {
        bestRowDist = dist;
        bestRow = row;
      }
    }
    if (!bestRow) return null;

    // Pick closest gap (0..6) horizontally
    let bestGap = -1;
    let bestGapDist = cellW * 0.65;
    for (let g = 0; g < COLS - 1; g++) {
      const gapX = rect.left + 2 + cellW * (g + 1);
      const dist = Math.abs(clientX - gapX);
      if (dist < bestGapDist) {
        bestGapDist = dist;
        bestGap = g;
      }
    }
    if (bestGap === -1) return null;

    return { row: bestRow, gapIndex: bestGap };
  }

  function startDrag(info) {
    // Clear any prior drag
    if (state.drag) endDrag(null, true);

    state.drag = {
      ...info,
      lastX: info.startX,
      lastY: info.startY,
      active: false,
      target: null
    };

    if (info.sourceType === 'palette') {
      // Immediately activate ghost when dragging from palette? Wait until small move
      // so quick clicks can toggle click-to-stamp mode smoothly!
    } else if (info.sourceChip) {
      info.sourceChip.classList.add('is-dragging-source');
      activateGhost(info.sign, info.startX, info.startY);
      state.drag.active = true;
      sfx.pick();
    }

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  }

  function activateGhost(sign, x, y) {
    el.dragGhost.className = `drag-ghost ${SIGN_CLASS[sign]}`;
    el.dragGhost.textContent = DISPLAY_SYMBOLS[sign];
    el.dragGhost.style.left = `${x}px`;
    el.dragGhost.style.top = `${y}px`;
    el.dragGhost.hidden = false;
  }

  function updateDragTarget(clientX, clientY) {
    const drag = state.drag;
    if (!drag) return;
    const target = findDropTarget(clientX, clientY);
    drag.target = target;

    clearDropHighlight();
    if (target) {
      highlightedRowEl = target.row.el;
      highlightedGapEl = target.row.gapEls[target.gapIndex];
      highlightedRowEl.classList.add('is-target-row');
      highlightedGapEl.classList.add('is-snap-active');
      el.dragGhost.classList.remove('is-discard');
    } else if (drag.sourceType === 'board') {
      el.dragGhost.classList.add('is-discard');
    } else {
      el.dragGhost.classList.remove('is-discard');
    }
  }

  function onPointerMove(e) {
    const drag = state.drag;
    if (!drag || e.pointerId !== drag.pointerId) return;

    drag.lastX = e.clientX;
    drag.lastY = e.clientY;

    if (!drag.active) {
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (Math.hypot(dx, dy) < 5) return;
      drag.active = true;
      activateGhost(drag.sign, e.clientX, e.clientY);
      sfx.pick();
      // Dragging from palette clears any stale click selection
      setSelectedPaletteSign(null);
    }

    el.dragGhost.style.left = `${e.clientX}px`;
    el.dragGhost.style.top = `${e.clientY}px`;
    updateDragTarget(e.clientX, e.clientY);
  }

  function onPointerUp(e) {
    const drag = state.drag;
    if (!drag || e.pointerId !== drag.pointerId) return;
    endDrag(e, false);
  }

  function onPointerCancel(e) {
    const drag = state.drag;
    if (!drag || e.pointerId !== drag.pointerId) return;
    endDrag(e, true);
  }

  function endDrag(e, cancelled) {
    const drag = state.drag;
    state.drag = null;

    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);

    el.dragGhost.hidden = true;
    el.dragGhost.classList.remove('is-discard');
    clearDropHighlight();

    if (!drag) return;
    if (drag.sourceChip) drag.sourceChip.classList.remove('is-dragging-source');

    // Quick click on a palette sign toggles click-to-stamp selection
    if (!drag.active && drag.sourceType === 'palette' && !cancelled) {
      const next = state.selectedPaletteSign === drag.sign ? null : drag.sign;
      setSelectedPaletteSign(next);
      return;
    }

    if (cancelled || state.status !== 'playing' || !e) return;

    const target = findDropTarget(e.clientX, e.clientY);

    if (drag.sourceType === 'palette') {
      if (target) {
        placeSign(target.row, target.gapIndex, drag.sign);
      } else {
        spawnPoof(e.clientX, e.clientY);
      }
      return;
    }

    // Moving an existing placed sign on the board
    const srcRow = state.rows.find((r) => r.id === drag.sourceRowId);
    if (!srcRow || srcRow.clearing) return;

    if (!target) {
      // Dropped outside board -> remove sign
      removeSign(srcRow, drag.sourceGap, e.clientX, e.clientY);
      return;
    }

    const dstRow = target.row;
    const dstGap = target.gapIndex;

    // Dropped right back where it came from
    if (srcRow.id === dstRow.id && drag.sourceGap === dstGap) {
      return;
    }

    const existingDstSign = dstRow.signs[dstGap];

    if (srcRow.id === dstRow.id) {
      // Same row move (or swap if occupied)
      srcRow.signs[drag.sourceGap] = existingDstSign || null;
      dstRow.signs[dstGap] = drag.sign;
      renderPlacedSign(srcRow, drag.sourceGap);
      renderPlacedSign(dstRow, dstGap);
      sfx.snap();
      checkRow(dstRow);
    } else {
      // Cross-row move (or swap if destination occupied)
      srcRow.signs[drag.sourceGap] = existingDstSign || null;
      dstRow.signs[dstGap] = drag.sign;
      renderPlacedSign(srcRow, drag.sourceGap);
      renderPlacedSign(dstRow, dstGap);
      sfx.snap();
      checkRow(dstRow);
      if (!srcRow.clearing) {
        checkRow(srcRow, { quietInvalid: true });
      }
    }
  }

  function setSelectedPaletteSign(sign) {
    state.selectedPaletteSign = sign;
    document.body.classList.toggle('is-stamp-mode', Boolean(sign));
    const btns = el.signDock.querySelectorAll('.palette-sign');
    btns.forEach((btn) => {
      btn.classList.toggle('is-selected', btn.dataset.sign === sign);
    });
  }

  // ============ UI & HUD ============
  function updateStackUI() {
    const count = activeRowCount();
    const label = `${count}/${ROWS}`;
    el.stackValue.textContent = label;
    if (el.mStack) el.mStack.textContent = label;
    el.boardFrame.classList.toggle('is-danger', count >= 24 && state.status === 'playing');
  }

  function updateTimerUI() {
    const remaining = Math.max(0, (RISE_INTERVAL_MS - state.riseElapsed) / 1000);
    const pct = Math.min(100, (state.riseElapsed / RISE_INTERVAL_MS) * 100);
    const tLabel = `${remaining.toFixed(1)}s`;
    el.timerNum.textContent = tLabel;
    if (el.mTimer) el.mTimer.textContent = tLabel;
    el.timerBar.style.width = `${pct}%`;
    el.riseRailFill.style.height = `${pct}%`;

    const urgent = remaining <= 0.85 || activeRowCount() >= 24;
    el.timerBar.classList.toggle('is-urgent', urgent);
    el.riseRailFill.classList.toggle('is-urgent', urgent);
  }

  function updateHUD() {
    const scoreStr = state.score.toLocaleString();
    el.scoreValue.textContent = scoreStr;
    if (el.mScore) el.mScore.textContent = scoreStr;
    el.bestValue.textContent = state.bestScore.toLocaleString();
    el.clearedValue.textContent = String(state.cleared);
    if (el.mCleared) el.mCleared.textContent = String(state.cleared);
    updateStackUI();

    const now = performance.now();
    const comboActive = state.combo > 1 && now - state.lastClearTime <= COMBO_WINDOW_MS;
    if (comboActive) {
      el.comboPill.textContent = `×${Math.min(5, state.combo)}`;
      el.comboPill.hidden = false;
    } else {
      el.comboPill.hidden = true;
    }

    el.feedList.innerHTML = '';
    if (state.feed.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'feed-empty';
      empty.textContent = 'Solve a row to log it here';
      el.feedList.appendChild(empty);
    } else {
      for (const item of state.feed) {
        const li = document.createElement('li');
        li.className = 'feed-item';
        const eqSpan = document.createElement('span');
        eqSpan.textContent = item.text;
        const ptsSpan = document.createElement('span');
        ptsSpan.className = 'feed-pts';
        ptsSpan.textContent = `+${item.pts}`;
        li.append(eqSpan, ptsSpan);
        el.feedList.appendChild(li);
      }
    }
  }

  function updateMuteUI() {
    el.iconSoundOn.hidden = sfx.muted;
    el.iconSoundOff.hidden = !sfx.muted;
    el.btnMute.classList.toggle('is-active', sfx.muted);
  }

  function updatePauseUI() {
    const paused = state.status === 'paused';
    el.iconPause.hidden = paused;
    el.iconPlay.hidden = !paused;
    el.pauseOverlay.hidden = !paused;
  }

  // ============ GAME FLOW ============
  function clearBoardDOM() {
    for (const row of state.rows) {
      if (row.feedbackTimer) clearTimeout(row.feedbackTimer);
    }
    state.rows = [];
    el.rowsLayer.innerHTML = '';
    el.fxLayer.innerHTML = '';
  }

  function startGame() {
    sfx.unlock();
    endDrag(null, true);
    setSelectedPaletteSign(null);
    clearBoardDOM();

    state.status = 'playing';
    state.riseElapsed = 0;
    state.score = 0;
    state.cleared = 0;
    state.combo = 0;
    state.lastClearTime = 0;
    state.longestEq = null;
    state.feed = [];

    el.startOverlay.hidden = true;
    el.pauseOverlay.hidden = true;
    el.gameOverOverlay.hidden = true;
    updatePauseUI();

    for (let i = 0; i < STARTER_ROWS; i++) {
      addNewRow({ animate: false, silent: true });
    }
    updateHUD();
    updateTimerUI();
    state.lastFrameTime = performance.now();
  }

  function seedIdlePreview() {
    clearBoardDOM();
    for (let i = 0; i < STARTER_ROWS; i++) {
      addNewRow({ animate: false, silent: true });
    }
    updateHUD();
    updateTimerUI();
  }

  function togglePause() {
    if (state.status === 'playing') {
      state.status = 'paused';
      endDrag(null, true);
      updatePauseUI();
    } else if (state.status === 'paused') {
      state.status = 'playing';
      state.lastFrameTime = performance.now();
      updatePauseUI();
    }
  }

  function triggerGameOver() {
    state.status = 'gameover';
    endDrag(null, true);
    setSelectedPaletteSign(null);
    sfx.gameOver();

    el.finalScore.textContent = state.score.toLocaleString();
    el.finalBest.textContent = state.bestScore.toLocaleString();
    el.finalCleared.textContent = String(state.cleared);
    el.finalLongest.textContent = state.longestEq ? state.longestEq.text : '—';
    el.gameOverOverlay.hidden = false;
    updateStackUI();
  }

  function clearAllPlacedSigns() {
    if (state.status !== 'playing') return;
    let removed = 0;
    for (const row of state.rows) {
      if (row.clearing) continue;
      for (let g = 0; g < COLS - 1; g++) {
        if (row.signs[g]) {
          row.signs[g] = null;
          renderPlacedSign(row, g);
          removed++;
        }
      }
      clearRowFeedback(row);
    }
    if (removed > 0) {
      sfx.remove();
      showToast(`Cleared ${removed} sign${removed === 1 ? '' : 's'}`, 1200);
    }
  }

  function tick(now) {
    if (!state.lastFrameTime) state.lastFrameTime = now;
    const dt = Math.min(100, Math.max(0, now - state.lastFrameTime));
    state.lastFrameTime = now;

    if (state.status === 'playing') {
      state.riseElapsed += dt;
      if (state.riseElapsed >= RISE_INTERVAL_MS) {
        state.riseElapsed -= RISE_INTERVAL_MS;
        addNewRow({ animate: true });
      }
      updateTimerUI();

      // Decay combo pill visually when timer expires
      if (!el.comboPill.hidden && now - state.lastClearTime > COMBO_WINDOW_MS) {
        state.combo = 0;
        el.comboPill.hidden = true;
      }
    }

    state.rafId = requestAnimationFrame(tick);
  }

  // ============ EVENT WIRING ============
  function bindEvents() {
    // Top operator dock draggable buttons
    const paletteBtns = el.signDock.querySelectorAll('.palette-sign');
    paletteBtns.forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        if (state.status !== 'playing') {
          if (state.status === 'idle') showToast('Click "Start Game" to begin!', 1400);
          return;
        }
        startDrag({
          pointerId: e.pointerId,
          sign: btn.dataset.sign,
          sourceType: 'palette',
          startX: e.clientX,
          startY: e.clientY
        });
      });
    });

    el.btnStart.addEventListener('click', startGame);
    el.btnResume.addEventListener('click', togglePause);
    el.btnPauseRestart.addEventListener('click', startGame);
    el.btnPlayAgain.addEventListener('click', startGame);
    el.btnRestart.addEventListener('click', startGame);
    el.btnPause.addEventListener('click', togglePause);

    el.btnMute.addEventListener('click', () => {
      sfx.setMuted(!sfx.muted);
      saveValue(MUTE_KEY, sfx.muted ? 1 : 0);
      updateMuteUI();
    });

    el.btnPushRow.addEventListener('click', () => {
      if (state.status !== 'playing') return;
      state.riseElapsed = 0;
      if (addNewRow({ animate: true })) {
        state.score += 10;
        updateHUD();
        updateTimerUI();
      }
    });

    el.btnClearSigns.addEventListener('click', clearAllPlacedSigns);

    window.addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.key === 'p' || e.key === 'P') {
        if (state.status === 'playing' || state.status === 'paused') {
          e.preventDefault();
          togglePause();
        }
      } else if (e.key === 'm' || e.key === 'M') {
        sfx.setMuted(!sfx.muted);
        saveValue(MUTE_KEY, sfx.muted ? 1 : 0);
        updateMuteUI();
      } else if (e.key === 'r' || e.key === 'R') {
        if (state.status !== 'idle') startGame();
      } else if (e.key === 'Escape') {
        setSelectedPaletteSign(null);
        if (state.drag) endDrag(null, true);
      }
    });

    window.addEventListener('resize', () => {
      positionRows();
    });
  }

  // Boot
  initBoardChrome();
  bindEvents();
  seedIdlePreview();
  state.lastFrameTime = performance.now();
  state.rafId = requestAnimationFrame(tick);
})();
