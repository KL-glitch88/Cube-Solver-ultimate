(() => {
  'use strict';

  const { faces, names, colours, standard } = Cube;
  const byId = id => document.getElementById(id);
  const net = byId('net');
  const results = byId('results');
  const canvas = byId('cube-view');
  const ctx = canvas.getContext('2d');
  const replay = byId('replay-turn');
  const playbackBar = byId('playback-bar');
  const autoplayBtn = byId('autoplay-turn');
  const playSpeed = byId('play-speed');
  const resetViewBtn = byId('reset-view');
  const viewFacesEl = byId('view-faces');
  const issuePreview = byId('issue-preview');
  const shorterWrap = byId('shorter-wrap');
  const shorterMode = byId('shorter-mode');
  const undoBtn = byId('undo');
  const redoBtn = byId('redo');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const cornerPositions = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
  const sizeButtons = document.querySelectorAll('.cube-types button');
  const facePicker = byId('face-picker');
  const faceButtons = new Map();
  const drafts = new Map();
  let size = 2;
  let worker;
  let workerSize;
  let progressMessage = '';
  let isolationFailed = false;
  let requestId = 0;
  let busy = false;
  let busyStart = 0;
  let busyTimer = 0;
  let solveFailed = false;
  let autoplaying = false;
  let autoTimer = 0;
  let yaw = paintCube.DEFAULT_YAW ?? 0.6907;
  let pitch = paintCube.DEFAULT_PITCH ?? 0.5529;
  const undoStack = [];
  const redoStack = [];
  const sizeLabel = () => size + '×' + size;
  const perFace = () => size * size;
  const positionLabel = index => size === 2 ? cornerPositions[index]
    : 'row ' + (Math.floor(index / size) + 1) + ', column ' + (index % size + 1);
  const notation = move => typeof move === 'string' ? move : move.notation;
  const edgeGuides = {
    U: ['Back', 'Right'], R: ['Top', 'Back'], F: ['Top', 'Right'],
    D: ['Front', 'Right'], L: ['Top', 'Front'], B: ['Top', 'Left'],
  };
  const faceGroups = {};
  const tiles = [];
  const swatches = new Map();
  const schemeInputs = [];
  let stickers = Array(24).fill('');
  let scheme = standard.slice();
  let selected = 'W';
  let activeFace = 'F';
  let report = null;
  let alternatives = [];
  let choice = 0;
  let selectedIssue = null;
  let showingCorrection = false;
  let solution = null;
  let step = 0;
  let animationFrame = 0;
  let repairFrame = 0;
  let previewAfterTurn = false;

  function emptyStickers(cubeSize) {
    const arr = Array(6 * cubeSize * cubeSize).fill('');
    if (cubeSize % 2 === 1) {
      const mid = Math.floor(cubeSize * cubeSize / 2);
      faces.forEach((_, fi) => { arr[fi * cubeSize * cubeSize + mid] = standard[fi]; });
    }
    return arr;
  }

  function pushHistory() {
    undoStack.push(stickers.slice());
    if (undoStack.length > 60) undoStack.shift();
    redoStack.length = 0;
  }

  function stopAutoplay() {
    autoplaying = false;
    clearTimeout(autoTimer);
    autoTimer = 0;
    if (autoplayBtn) autoplayBtn.textContent = '▶ Play';
  }

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function button(text, className, onClick) {
    const element = node('button', text, className);
    element.type = 'button';
    element.addEventListener('click', onClick);
    return element;
  }

  function resetResult() {
    stopAutoplay();
    cancelAnimationFrame(animationFrame);
    stopRepairPlayback();
    if (busy && workerSize === 5) {
      worker?.terminate();
      worker = undefined;
    }
    progressMessage = '';
    isolationFailed = false;
    clearInterval(busyTimer);
    busyTimer = 0;
    requestId++;
    busy = false;
    solveFailed = false;
    previewAfterTurn = false;
    report = null;
    solution = null;
    alternatives = [];
    choice = 0;
    selectedIssue = null;
    showingCorrection = false;
    step = 0;
  }

  function buildFaces() {
    net.replaceChildren();
    tiles.length = 0;
    faces.forEach(face => {
      const block = node('div', '', 'face');
      block.style.setProperty('--face', face);
      block.setAttribute('role', 'group');
      block.setAttribute('aria-label', names[face] + ' face');
      const title = node('div', '', 'face-name');
      title.append(node('b', face), node('span', names[face]));
      const grid = node('div', '', 'face-stickers');
      for (let i = 0; i < perFace(); i++) {
        const index = tiles.length;
        const tile = button('', 'tile', () => {
          if (stickers[index] === selected) {
            focusFace(face);
            return;
          }
          pushHistory();
          stickers[index] = selected;
          focusFace(face);
          resetResult();
          draw();
        });
        tile.addEventListener('focus', () => focusFace(face));
        grid.append(tile);
        tiles.push(tile);
      }
      block.append(title, grid);
      net.append(block);
      faceGroups[face] = block;
    });
  }

  faces.forEach((face, fi) => {
    const tab = button('', 'secondary', () => focusFace(face));
    tab.append(node('span', face), node('span', '', 'face-badge'));
    tab.setAttribute('aria-label', names[face] + ' face');
    faceButtons.set(face, tab);
    facePicker.append(tab);
    const label = node('label', names[face] + ' (' + face + ')');
    const select = node('select');
    Object.entries(colours).forEach(([code, [name]]) => select.add(new Option(name, code)));
    select.value = scheme[fi];
    select.addEventListener('change', () => {
      scheme = schemeInputs.map(input => input.value);
      resetResult();
      draw();
    });
    schemeInputs.push(select);
    label.append(select);
    byId('scheme').append(label);
  });

  for (const code of ['W', 'Y', 'R', 'O', 'G', 'B', '']) {
    const swatch = button('', code ? 'colour' : 'colour erase', () => {
      selected = code;
      drawPalette();
    });
    if (code) {
      swatch.append(node('span', code), node('span', '', 'swatch-count'));
      swatch.style.setProperty('--swatch', colours[code][1]);
    } else {
      swatch.textContent = 'Erase';
    }
    swatch.setAttribute('aria-label', code ? colours[code][0] : 'Erase a sticker');
    swatches.set(code, swatch);
    byId('palette').append(swatch);
  }

  function drawPalette() {
    swatches.forEach((swatch, code) => swatch.setAttribute('aria-pressed', String(code === selected)));
  }

  function focusFace(face) {
    activeFace = face;
    Object.entries(faceGroups).forEach(([key, group]) => group.classList.toggle('active', key === face));
    faceButtons.forEach((tab, key) => tab.setAttribute('aria-pressed', String(key === face)));
    const [above, right] = edgeGuides[face];
    byId('face-guide').replaceChildren(
      node('strong', names[face] + ' face (' + face + ')'),
      node('p', above + ' edge at the top.'),
      node('p', right + ' edge on the right.'),
    );
  }

  function previewRepair() {
    if (!selectedIssue) return alternatives[choice];
    return showingCorrection ? issueCorrection() : undefined;
  }

  function issueCorrection() {
    return selectedIssue.repair ?? selectedIssue.swaps?.[selectedIssue.swap];
  }

  function previewFlags() {
    return previewRepair()?.changes ?? selectedIssue?.facelets ?? report?.flags
      ?? report?.faults?.flatMap(fault => Cube.corners[fault.slot]) ?? [];
  }

  function drawEntry() {
    const flags = new Set(previewFlags());
    const count = stickers.filter(Boolean).length;
    const expectedPerColour = perFace();
    const progress = node('progress');
    progress.max = stickers.length;
    progress.value = count;
    progress.setAttribute('aria-label', 'Stickers entered');
    byId('progress').replaceChildren(progress, node('span', count + ' / ' + stickers.length));
    tiles.forEach((tile, index) => {
      const colour = stickers[index];
      tile.textContent = colour || '·';
      tile.dataset.filled = String(Boolean(colour));
      tile.style.setProperty('--swatch', colour ? colours[colour][1] : 'transparent');
      tile.classList.toggle('flag', flags.has(index));
      tile.setAttribute('aria-label', names[faces[Math.floor(index / expectedPerColour)]] + ' ' + positionLabel(index % expectedPerColour) + ', ' + (colour ? colours[colour][0] : 'empty'));
    });
    // Live colour counters on palette swatches
    const colourCounts = {};
    for (const c of stickers) if (c) colourCounts[c] = (colourCounts[c] || 0) + 1;
    swatches.forEach((swatch, code) => {
      if (!code) return;
      const n = colourCounts[code] || 0;
      const counter = swatch.querySelector('.swatch-count');
      if (counter) counter.textContent = n + '/' + expectedPerColour;
      swatch.classList.toggle('over', n > expectedPerColour);
      swatch.classList.toggle('done', n === expectedPerColour);
      swatch.setAttribute('aria-label', colours[code][0] + ', ' + n + ' of ' + expectedPerColour + ' entered');
    });
    // Per-face completion and flag badges
    faces.forEach((face, fi) => {
      const tab = faceButtons.get(face);
      if (!tab) return;
      const start = fi * expectedPerColour;
      let filled = 0;
      let flagged = false;
      for (let i = start; i < start + expectedPerColour; i++) {
        if (stickers[i]) filled++;
        if (flags.has(i)) flagged = true;
      }
      const complete = filled === expectedPerColour;
      tab.classList.toggle('complete', complete);
      tab.classList.toggle('has-flag', flagged);
      const badge = tab.querySelector('.face-badge');
      if (badge) badge.textContent = complete ? '✓' : filled + '/' + expectedPerColour;
    });
    if (undoBtn) undoBtn.disabled = !undoStack.length;
    if (redoBtn) redoBtn.disabled = !redoStack.length;
    const duplicate = size % 2 === 0 && new Set(scheme).size !== 6;
    byId('solve').disabled = duplicate || busy;
    byId('scheme-error').textContent = duplicate ? 'Choose each reference colour once.' : '';
  }

  function drawPreview({ data: playbackData, flags: playbackFlags, caption } = {}) {
    const nextMove = solution?.moves[step];
    const repair = previewRepair();
    const data = playbackData ?? (solution ? solution.states[step + Number(previewAfterTurn)] : repair?.next ?? stickers);
    const label = nextMove ? (previewAfterTurn ? 'After move ' : 'Before move ') + (step + 1) : 'Solved';
    byId('preview-label').textContent = caption ?? (solution ? label
      : repair ? (selectedIssue && !selectedIssue.repair ? 'Corner comparison' : 'Suggested layout')
        : selectedIssue ? 'Selected issue' : busy ? 'Checking…' : 'Live entry');
    if (playbackBar) playbackBar.hidden = !nextMove || !ctx;
    replay.hidden = !nextMove || !ctx;
    replay.textContent = reducedMotion.matches ? (previewAfterTurn ? 'Show before turn' : 'Show after turn') : '↻ Replay turn';
    const orbited = Math.abs(yaw - (paintCube.DEFAULT_YAW ?? 0.6907)) > 0.02 || Math.abs(pitch - (paintCube.DEFAULT_PITCH ?? 0.5529)) > 0.02;
    if (resetViewBtn) resetViewBtn.hidden = !orbited;
    const shownFaces = paintCube.visibleFaces ? paintCube.visibleFaces(yaw, pitch) : ['U', 'F', 'R'];
    if (viewFacesEl) {
      viewFacesEl.replaceChildren(...shownFaces.map(face => {
        const chip = node('span');
        chip.append(node('b', face), document.createTextNode(' ' + names[face]));
        return chip;
      }));
    }
    canvas.setAttribute('aria-label', shownFaces.map(face => {
      const index = faces.indexOf(face) * perFace();
      return names[face] + ' face: ' + data.slice(index, index + perFace()).map(c => c ? colours[c][0] : 'empty').join(', ');
    }).join('. '));
    if (!ctx) return;
    const demo = size === 2 && !solution && !repair && stickers.every(c => !c);
    const visual = demo ? ['W', 'G', 'Y', 'W', 'B', 'R', 'O', 'Y', 'G', 'R', 'B', 'G'] : data;
    paintCube(ctx, visual, {
      move: nextMove, size, completed: previewAfterTurn, flags: playbackFlags ?? previewFlags(), yaw, pitch,
      corrected: showingCorrection,
    });
    if (demo) canvas.setAttribute('aria-label', 'Illustration of a scrambled 2×2 cube');
  }

  function playTurn() {
    cancelAnimationFrame(animationFrame);
    const move = solution?.moves[step];
    if (!ctx || !move) {
      stopAutoplay();
      return;
    }
    const speed = Number(playSpeed?.value) || 1;
    if (reducedMotion.matches) {
      previewAfterTurn = !previewAfterTurn;
      drawPreview();
      if (autoplaying) {
        autoTimer = setTimeout(() => {
          if (!autoplaying || !solution) return;
          if (step + 1 < solution.moves.length) {
            step++;
            previewAfterTurn = false;
            drawPreview();
            renderSolution();
            playTurn();
          } else {
            step = solution.moves.length;
            stopAutoplay();
            drawPreview();
            renderSolution();
          }
        }, Math.round(700 / speed));
      }
      return;
    }
    previewAfterTurn = false;
    drawPreview();
    const introStart = performance.now();
    const turnDelay = Math.round(280 / speed);
    const start = introStart + turnDelay;
    const duration = Math.round((notation(move).endsWith('2') ? 920 : 680) / speed);
    const data = solution.states[step];
    const label = byId('preview-label');
    const playingLabel = 'Playing move ' + (step + 1) + ' · ' + notation(move);

    function easeInOutCubic(t) {
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    }

    function frame(now) {
      if (now < start) {
        const intro = Math.min(1, (now - introStart) / (turnDelay * 0.85));
        const easedIntro = 1 - Math.pow(1 - intro, 3);
        paintCube(ctx, data, { move, size, fraction: 0, intro: easedIntro, yaw, pitch });
        animationFrame = requestAnimationFrame(frame);
        return;
      }
      const fraction = Math.min(1, (now - start) / duration);
      if (fraction >= 1) {
        previewAfterTurn = true;
        drawPreview();
        if (autoplaying && solution) {
          autoTimer = setTimeout(() => {
            if (!autoplaying || !solution) return;
            if (step + 1 < solution.moves.length) {
              step++;
              previewAfterTurn = false;
              drawPreview();
              renderSolution();
              playTurn();
            } else {
              step = solution.moves.length;
              stopAutoplay();
              drawPreview();
              renderSolution();
            }
          }, Math.round(320 / speed));
        }
        return;
      }
      if (label.textContent !== playingLabel) label.textContent = playingLabel;
      const eased = easeInOutCubic(fraction);
      paintCube(ctx, data, { move, size, fraction: eased, intro: 1, yaw, pitch });
      animationFrame = requestAnimationFrame(frame);
    }
    animationFrame = requestAnimationFrame(frame);
  }

  function status(label, warning = false) {
    return node('div', label, warning ? 'result-status warn' : 'result-status');
  }

  function showResults() {
    if (matchMedia('(max-width: 700px)').matches) {
      const destination = solution?.moves[step] ? canvas.closest('.preview') : results;
      destination.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }

  const faceAt = index => faces[Math.floor(index / perFace())];
  const stickerLocation = index => names[faceAt(index)] + ' ' + positionLabel(index % perFace());

  function aimPreview(targetFaces) {
    if (!targetFaces.length) return;
    const direction = [0, 0, 0];
    for (const face of targetFaces) {
      Cube.vectors[face][0].forEach((value, axis) => { direction[axis] += value; });
    }
    if (direction.every(value => value === 0)) {
      aimPreview(targetFaces.slice(0, 1));
      return;
    }
    const [x, y, z] = direction;
    const hasSide = x !== 0 || z !== 0;
    yaw = hasSide ? Math.atan2(x, z) : paintCube.DEFAULT_YAW;
    pitch = y ? Math.sign(y) * (hasSide ? 0.55 : 1.1) : 0.25;
  }

  function stopRepairPlayback() {
    cancelAnimationFrame(repairFrame);
    repairFrame = 0;
  }

  function refreshIssuePreview(focusSelector) {
    drawEntry();
    drawPreview();
    drawIssuePreview();
    if (focusSelector) issuePreview.querySelector(focusSelector)?.focus({ preventScroll: true });
  }

  function playRepair() {
    stopRepairPlayback();
    const correction = issueCorrection();
    const correctionFaces = [...new Set(correction.changes.map(faceAt))];
    const comparisonFaces = selectedIssue.repair ? correctionFaces : selectedIssue.facelets.map(faceAt);
    const finish = () => {
      repairFrame = 0;
      showingCorrection = true;
      const replayFocused = document.activeElement === issuePreview.querySelector('.issue-replay');
      refreshIssuePreview(replayFocused ? '.issue-replay' : undefined);
    };
    aimPreview(comparisonFaces);
    canvas.closest('.preview').scrollIntoView({ block: 'start' });
    if (reducedMotion.matches || !ctx) {
      finish();
      return;
    }

    if (showingCorrection) {
      showingCorrection = false;
      refreshIssuePreview('.issue-replay');
    }
    const axes = new Set(correctionFaces.map(face => Cube.vectors[face][0].findIndex(Boolean)));
    const groups = axes.size === correctionFaces.length ? [correction.changes]
      : correctionFaces.map(face => correction.changes.filter(index => faceAt(index) === face));
    let data = stickers.slice();
    function playGroup(groupIndex) {
      const flags = groups[groupIndex];
      const next = data.slice();
      for (const index of flags) next[index] = correction.next[index];
      if (groups.length > 1) aimPreview([faceAt(flags[0])]);
      const caption = groups.length === 1 ? 'Entered colours' : 'Change ' + (groupIndex + 1) + ' of ' + groups.length;
      drawPreview({ data, flags, caption });
      const start = performance.now();
      function frame(now) {
        const elapsed = now - start;
        const fraction = Math.max(0, Math.min(1, (elapsed - 500) / 1050));
        paintCube(ctx, data, { size, yaw, pitch, flags, correction: { next, fraction } });
        if (elapsed < 1900) {
          repairFrame = requestAnimationFrame(frame);
        } else if (groupIndex + 1 < groups.length) {
          data = next;
          playGroup(groupIndex + 1);
        } else {
          finish();
        }
      }
      repairFrame = requestAnimationFrame(frame);
    }
    playGroup(0);
  }

  function mirroredCornerSwaps(facelets) {
    return [[0, 1], [0, 2], [1, 2]].map(pair => {
      const changes = pair.map(index => facelets[index]);
      const [a, b] = changes;
      const next = stickers.slice();
      [next[a], next[b]] = [next[b], next[a]];
      return { changes, next };
    });
  }

  function diagnosisItem(list, title, detail, { facelets = [], colour, guidance, groupByFace = false, mirrored = false } = {}) {
    const index = list.children.length;
    const issue = { title, detail, facelets, colour, guidance, groupByFace, index };
    const item = node('li');
    const control = button('', 'issue-button', () => {
      stopRepairPlayback();
      const relevant = alternatives.find(repair => repair.changes.some(sticker => colour
        ? stickers[sticker] === colour || repair.next[sticker] === colour : facelets.includes(sticker)));
      // A correction can resolve a reported piece by changing its reference centres.
      selectedIssue = { ...issue, repair: relevant ?? alternatives[0] };
      if (mirrored && facelets.length === 3 && !selectedIssue.repair) {
        selectedIssue.swaps = mirroredCornerSwaps(facelets);
        selectedIssue.swap = 0;
      }
      showingCorrection = false;
      const target = [...new Set((facelets.length ? facelets : selectedIssue.repair?.changes ?? []).map(faceAt))];
      aimPreview(target);
      draw();
      issuePreview.querySelector('h3').focus({ preventScroll: true });
      canvas.closest('.preview').scrollIntoView({ block: 'start' });
    });
    control.setAttribute('aria-pressed', String(selectedIssue?.index === index));
    control.setAttribute('aria-controls', 'issue-preview cube-view');
    control.append(node('strong', title), document.createTextNode(' · ' + detail));
    item.append(control);
    list.append(item);
  }

  function drawIssuePreview() {
    issuePreview.hidden = !selectedIssue;
    if (!selectedIssue) {
      issuePreview.replaceChildren();
      return;
    }
    const { index, title, detail, facelets, guidance, repair, groupByFace, swaps, swap } = selectedIssue;
    const correction = issueCorrection();
    const heading = node('h3', title);
    heading.id = 'issue-title';
    heading.tabIndex = -1;
    issuePreview.replaceChildren(heading, node('p', detail), node('p', guidance));
    if (swaps) {
      const select = node('select');
      select.id = 'corner-swap';
      swaps.forEach(({ changes }, option) => select.add(new Option(
        changes.map(position => names[faceAt(position)]).join(' ↔ '), option,
      )));
      select.value = String(swap);
      select.addEventListener('change', () => {
        stopRepairPlayback();
        selectedIssue.swap = Number(select.value);
        showingCorrection = false;
        aimPreview(facelets.map(faceAt));
        refreshIssuePreview('#corner-swap');
      });
      const label = node('label', 'Compare a pair', 'corner-swap');
      label.htmlFor = select.id;
      label.append(select);
      issuePreview.append(node('p', 'Each example swaps two entered colours on this corner. Use it to compare with your cube and edit any entries that differ.'), label);
    }
    if (correction) {
      const playback = node('div', '', 'issue-actions');
      playback.append(button(reducedMotion.matches ? 'Show colour changes' : '▶ Watch colour changes',
        'primary issue-replay', playRepair));
      issuePreview.append(playback);
    }
    const visibleStickers = showingCorrection ? correction.changes : facelets;
    const targetFaces = [...new Set((swaps ? facelets : visibleStickers).map(faceAt))];
    if (targetFaces.length > 1) {
      const controls = node('div', '', 'issue-actions');
      controls.setAttribute('role', 'group');
      controls.setAttribute('aria-label', 'Show a face in the preview');
      for (const face of targetFaces) {
        controls.append(button(names[face], 'secondary', () => {
          stopRepairPlayback();
          aimPreview([face]);
          focusFace(face);
          drawPreview();
        }));
      }
      issuePreview.append(controls);
    }
    if (visibleStickers.length) {
      const details = node('ul', '', 'changes');
      if (groupByFace && !showingCorrection) {
        for (const face of targetFaces) {
          const count = facelets.filter(sticker => faceAt(sticker) === face).length;
          listItem(details, names[face], count + (count === 1 ? ' sticker' : ' stickers'));
        }
      } else {
        for (const sticker of visibleStickers) {
          const entered = colours[stickers[sticker]]?.[0] ?? 'Empty';
          const label = showingCorrection ? entered + ' → ' + colours[correction.next[sticker]][0] : entered;
          listItem(details, stickerLocation(sticker), label);
        }
      }
      issuePreview.append(details);
    }
    const actions = node('div', '', 'issue-actions');
    if (visibleStickers.length) {
      actions.append(button('Edit highlighted stickers', 'text-button', () => {
        if (repairFrame) {
          stopRepairPlayback();
          drawPreview();
        }
        const sticker = visibleStickers.find(position => faceAt(position) === activeFace) ?? visibleStickers[0];
        focusFace(faceAt(sticker));
        tiles[sticker].focus();
      }));
    }
    if (correction) {
      const compare = button(showingCorrection ? 'Show entered colours' : swaps ? 'Show comparison' : 'Show suggested colours', 'secondary', () => {
        stopRepairPlayback();
        showingCorrection = !showingCorrection;
        const target = swaps ? facelets : showingCorrection || !facelets.length ? correction.changes : facelets;
        aimPreview([...new Set(target.map(faceAt))]);
        refreshIssuePreview('.issue-compare');
      });
      compare.classList.add('issue-compare');
      actions.append(compare);
      if (repair && showingCorrection) {
        actions.append(button('Apply suggestion & solve', 'primary', () => {
          pushHistory();
          stickers = repair.next.slice();
          runCheck();
        }));
      }
    }
    actions.append(button('Back to issues', 'text-button', () => {
      stopRepairPlayback();
      drawPreview();
      results.querySelectorAll('.issue-button')[index]?.focus();
    }));
    issuePreview.append(actions);
  }

  async function prepareIsolation(example, id) {
    if (!isSecureContext || !('serviceWorker' in navigator)) throw new Error('Isolation is unavailable');
    progressMessage = 'Preparing the 5×5 solver…';
    drawResults();
    await navigator.serviceWorker.register('isolation-sw.js', { scope: './' });
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          navigator.serviceWorker.removeEventListener('controllerchange', changed);
          reject(new Error('Service worker did not activate'));
        }, 10000);
        function changed() {
          if (!navigator.serviceWorker.controller) return;
          clearTimeout(timeout);
          navigator.serviceWorker.removeEventListener('controllerchange', changed);
          resolve();
        }
        navigator.serviceWorker.addEventListener('controllerchange', changed);
        changed();
      });
    }
    if (id !== requestId || !busy) return;
    drafts.set(size, { stickers, scheme, selected, activeFace });
    sessionStorage.setItem('cube-isolation-resume', JSON.stringify({
      drafts: [...drafts], example, shorter: Boolean(shorterMode?.checked),
    }));
    location.reload();
  }

  function checkLargeCube(example) {
    const id = ++requestId;
    busy = true;
    busyStart = Date.now();
    clearInterval(busyTimer);
    busyTimer = setInterval(() => {
      if (id === requestId && busy) drawResults();
    }, 1000);
    draw();
    showResults();
    const fail = () => {
      if (id !== requestId) return;
      clearInterval(busyTimer);
      busyTimer = 0;
      busy = false;
      if (workerSize === 5) {
        worker?.terminate();
        worker = undefined;
      }
      solveFailed = true;
      draw();
    };
    try {
      if (worker && (workerSize === 5) !== (size === 5)) {
        worker.terminate();
        worker = undefined;
      }
      worker ??= new Worker(size === 5 ? 'solver5-worker.js' : 'solver4-worker.js');
      workerSize = size;
      worker.onerror = () => {
        worker.terminate();
        worker = undefined;
        fail();
      };
      worker.onmessageerror = worker.onerror;
      worker.onmessage = ({ data }) => {
        if (data.id !== requestId) return;
        if (data.progress) {
          progressMessage = data.progress;
          drawResults();
          return;
        }
        if (data.needsIsolation) {
          worker.terminate();
          worker = undefined;
          prepareIsolation(example, id).catch(() => {
            isolationFailed = true;
            fail();
          });
          return;
        }
        if (data.failed) return fail();
        if (workerSize === 5) {
          worker.terminate();
          worker = undefined;
        }
        clearInterval(busyTimer);
        busyTimer = 0;
        busy = false;
        stickers = data.stickers;
        if (data.errors) {
          report = { errors: data.errors, flags: data.errors.flatMap(error => error.facelets ?? []) };
          alternatives = data.repairs;
        } else {
          solution = { states: data.states, moves: data.moves };
        }
        draw();
        showResults();
        if (!reducedMotion.matches) playTurn();
      };
      worker.postMessage({ id, size, stickers, scheme, example, shorter: size === 5 && Boolean(shorterMode?.checked) });
    } catch {
      fail();
    }
  }

  function renderLargeDiagnosis() {
    results.replaceChildren(status('Impossible layout', true), node('h3', 'Check the ' + sizeLabel() + ' sticker layout'));
    results.append(node('p', size % 2 === 1
      ? 'Compare the entries with your cube. The six centre stickers define the colours of its solved faces.'
      : 'Compare the entries with your cube and check the selected colour scheme. The four centres of a colour can be on different faces in a scramble.'));
    const list = node('ul', '', 'result-faults');
    const descriptions = {
      'invalid-corner': 'These three colours cannot form a corner.',
      'mirrored-corner': 'These corner colours are in reverse order.',
      'duplicate-corner': 'This corner repeats a combination already entered.',
      'twisted-corner': 'The corners have a combined twist that normal turns cannot undo.',
      'invalid-edge': 'These two colours cannot form an edge in this centre layout.',
      'duplicate-edge': 'This edge colour pair appears more than once.',
      'centre-orbit': 'A centre-piece group has the wrong number of this colour.',
      'invalid-wing': 'These two stickers cannot form an edge piece in this colour scheme.',
      'duplicate-wing': 'This edge piece repeats an orientation and colour pair already entered.',
      'flipped-edge': 'An edge piece cannot be flipped in isolation on this cube.',
      'parity': 'Two pieces appear swapped in a way normal turns cannot undo.',
      'duplicate-centre-colour': 'Each of the six centre stickers should have a different colour.',
      'unknown-colour': 'One or more stickers do not match the six cube colours.',
    };
    const errorLabels = {
      'twisted-corner': 'Corner orientation',
      'flipped-edge': 'Edge orientation',
      'parity': 'Piece parity',
      'duplicate-centre-colour': 'Centre colours',
      'unknown-colour': 'Sticker colour',
    };
    const guidance = {
      'invalid-corner': 'Compare all three highlighted stickers on this corner with the same piece on your cube.',
      'mirrored-corner': 'Compare the three stickers with the same corner on your cube. If several corners are flagged, first check the centre colours and the top edge you used for each face.',
      'duplicate-corner': 'Find the two corners with these colours in the entry and compare both with the physical pieces.',
      'twisted-corner': 'Compare the colour order on the physical corners. Use a suggested orientation if you can identify a corner that was twisted.',
      'invalid-edge': 'Check both stickers on the highlighted edge against the same physical piece and its adjoining faces.',
      'duplicate-edge': 'Compare the repeated edge pair with your cube and re-enter any colour that differs.',
      'invalid-wing': 'Compare both stickers on the highlighted wing edge. Check which side of the middle edge it sits on.',
      'duplicate-wing': 'Compare the repeated wing edge with its physical position on either side of the middle edge.',
      'centre-orbit': 'Compare the indicated centre pieces with your cube, checking which row and column each belongs to.',
      'flipped-edge': 'Compare both sides of each middle edge. Use a suggested orientation if you can identify the flipped piece.',
      'parity': 'Check that each face was entered with the indicated top edge. Then compare the edge and corner locations with your cube for swapped pieces.',
      'duplicate-centre-colour': 'Check the fixed centres on the faces shown and correct the one that differs from your cube.',
      'unknown-colour': 'Compare the highlighted stickers against the six colours used by your cube.',
    };
    const cornerChipByLabel = {
      'top right front': 'URF',
      'top front left': 'UFL',
      'top left back': 'ULB',
      'top back right': 'UBR',
      'bottom front right': 'DFR',
      'bottom left front': 'DLF',
      'bottom back left': 'DBL',
      'bottom right back': 'DRB',
    };
    const largeChipTitle = label => {
      const cornerMatch = label.match(/^Reorient the (.+) corner$/);
      if (cornerMatch) return cornerChipByLabel[cornerMatch[1]] ?? cornerMatch[1];
      const edgeMatch = label.match(/^Reorient the (.+) edge$/);
      if (edgeMatch) return edgeMatch[1];
      const entryMatch = label.match(/^([URFDLB]) face · rotate entry (\d+°) clockwise$/);
      if (entryMatch) return names[entryMatch[1]] + ' (' + entryMatch[1] + ') · ' + entryMatch[2];
      return label;
    };
    for (const error of report.errors) {
      const faceIndex = faces.indexOf(error.face);
      const fallbackColour = size % 2 === 1 && faceIndex >= 0 ? stickers[faceIndex * perFace() + Math.floor(perFace() / 2)] : scheme[faceIndex];
      const colourCode = error.colour ?? fallbackColour;
      const colour = colours[colourCode]?.[0];
      const locations = error.facelets?.map(stickerLocation).join(' / ') ?? '';
      const prefix = error.code === 'duplicate-centre-colour' && colour && locations
        ? colour + ' (' + locations + ')'
        : colour || locations || errorLabels[error.code] || 'Layout check';
      const detail = error.code === 'colour-count' ? error.count + ' stickers entered, ' + error.expected + ' expected.'
        : error.code === 'centre-orbit' ? error.count + ' centre stickers entered, ' + error.expected + ' expected in that centre group.'
        : error.code === 'centre-count' ? error.count + ' centre stickers entered, 4 expected.'
        : descriptions[error.code] ?? 'Check the sticker colours.';
      const totalCount = error.code === 'colour-count';
      const centreCount = error.code === 'centre-count';
      const positions = error.facelets ?? (totalCount || centreCount ? stickers.flatMap((sticker, index) => {
        const row = Math.floor(index % perFace() / size);
        const column = index % size;
        const isCentre = row > 0 && row < size - 1 && column > 0 && column < size - 1;
        return sticker === colourCode && (totalCount || isCentre) ? [index] : [];
      }) : []);
      diagnosisItem(list, prefix, detail, {
        facelets: positions,
        colour: colourCode,
        groupByFace: totalCount,
        mirrored: error.code === 'mirrored-corner',
        guidance: guidance[error.code] ?? (totalCount || centreCount
          ? 'Use the face buttons to review where this colour was entered. Compare those faces with your cube to find the missing or extra entries.'
          : 'Check the listed positions and the way each face is oriented against your cube.'),
      });
    }
    results.append(list);
    const repair = alternatives[choice];
    if (!repair) {
      results.append(node('p', 'Re-enter any listed positions, or recheck the colour totals, swapped pieces, and centre squares across all six faces.'));
      return;
    }
    results.append(node('p', alternatives.length > 1
      ? 'Several corrections would make this layout solvable. Compare each suggestion with your cube to find what actually changed.'
      : 'Compare this possible correction with your cube before applying it.', 'compare-tip'));
    const options = node('div', '', 'candidate-list');
    if (alternatives.length > 1) {
      alternatives.forEach((candidate, index) => {
        const option = button(largeChipTitle(candidate.label), '', () => {
          stopRepairPlayback();
          choice = index;
          selectedIssue = null;
          showingCorrection = false;
          draw();
          results.querySelector('.candidate-list [aria-pressed=true]')?.focus({ preventScroll: true });
        });
        option.setAttribute('aria-label', candidate.label);
        option.setAttribute('aria-pressed', String(index === choice));
        options.append(option);
      });
    }
    const isEntryRepair = repair.label.includes('rotate entry');
    const isEdgeRepair = repair.label.endsWith(' edge');
    const card = node('div', '', 'repair-card');
    card.append(node('h4', repair.label));
    card.append(node('p', isEntryRepair
      ? 'Check how you held that face when you entered its colours. This changes the grid on screen only.'
      : isEdgeRepair
        ? 'If you know this edge piece was flipped, check its stickers or use your cube maker’s instructions to reseat it in the orientation below. Other edges may also be valid candidates.'
        : 'If you know this piece was twisted, use your cube maker’s instructions to reseat it in the orientation below. Avoid forcing the piece. Other corners may also be valid candidates.'));
    const changes = node('ul', '', 'changes');
    for (const index of repair.changes) {
      listItem(changes, stickerLocation(index) + ' ·', colours[stickers[index]][0] + ' → ' + colours[repair.next[index]][0]);
    }
    const actions = node('div', '', 'repair-actions');
    actions.append(button(isEntryRepair ? 'Correct the entry & solve' : 'Use this layout & solve', 'secondary', () => {
      stickers = repair.next.slice();
      runCheck();
    }));
    card.append(changes, actions);
    if (options.children.length) results.append(options);
    results.append(card);
  }


  function runCheck(scroll = true) {
    resetResult();
    if (size > 2) {
      const missing = stickers.filter(colour => !colour).length;
      if (missing) {
        report = { missing };
        draw();
      } else {
        checkLargeCube();
      }
      return;
    }
    report = Cube.analyse(stickers, scheme);
    if (report.valid) {
      const moves = Cube.solve(stickers, scheme);
      const states = [stickers.slice()];
      for (const move of moves) states.push(Cube.move(states.at(-1), move));
      solution = { moves, states };
    } else if (!report.missing) {
      alternatives = Cube.repairs(stickers, scheme, report);
    }
    draw();
    if (scroll && !report.missing) showResults();
    if (!reducedMotion.matches) playTurn();
  }

  function example(twisted) {
    if (new Set(scheme).size !== 6) {
      scheme = standard.slice();
      schemeInputs.forEach((input, index) => { input.value = scheme[index]; });
    }
    if (size > 2) {
      resetResult();
      checkLargeCube(twisted ? 'twisted' : 'scrambled');
      return;
    }
    const scramble = ['R', 'U', "F'", 'R2', "U'", 'F', 'R'];
    stickers = scramble.reduce(Cube.move, Cube.solved(scheme));
    if (twisted) stickers = Cube.twistCorner(stickers, 0);
    runCheck();
  }

  function turnText(move) {
    if (typeof move !== 'string') {
      const face = names[move.face].toLowerCase();
      const layers = move.from === 1 && move.to === size ? 'the whole cube'
        : move.from === 1 && move.to === 1 ? 'the outer ' + face + ' layer'
        : move.from === move.to ? 'only layer ' + move.from + ' from the ' + face + ' face'
        : 'layers ' + move.from + ' to ' + move.to + ' from the ' + face + ' face together';
      return 'Looking straight at the ' + face + ' face, turn ' + layers
        + (move.turns === 2 ? ' 180° in either direction.' : ' 90° ' + (move.turns === 1 ? 'clockwise.' : 'anticlockwise.'));
    }
    if (move.endsWith('2')) return 'Turn the ' + names[move[0]].toLowerCase() + ' face 180° in either direction.';
    return 'Turn the ' + names[move[0]].toLowerCase() + ' face 90° ' + (move.endsWith("'") ? 'anticlockwise' : 'clockwise') + '.';
  }

  function renderSolution() {
    const total = solution.moves.length;
    const done = step === total;
    const heading = total ? (done ? 'Cube solved' : total + (total === 1 ? ' turn to solve' : ' turns to solve')) : 'Already solved';
    results.replaceChildren(status(done ? 'All faces match' : 'Solvable layout'), node('h3', heading));
    if (!total) {
      results.append(node('p', 'All six faces are already solid colours.'));
      return;
    }
    results.append(node('p', 'Keep the same top and front reference. Judge direction while looking straight at the face you’re turning.'));
    let finishStart = -1;
    if (size >= 4) {
      let lastWide = -1;
      solution.moves.forEach((m, idx) => {
        if (typeof m !== 'string' && (m.from > 1 || m.to > 1)) lastWide = idx;
      });
      if (lastWide >= 0 && lastWide + 1 < total) finishStart = lastWide + 1;
    }
    const list = node('div', '', 'move-list');
    list.setAttribute('aria-label', 'Solution moves');
    if (finishStart > 0) list.append(node('div', 'Phase 1 · Centres & edge pairing (' + finishStart + ' moves)', 'phase-sep'));
    solution.moves.forEach((move, i) => {
      if (i === finishStart) list.append(node('div', 'Phase 2 · 3×3 finish (' + (total - finishStart) + ' moves)', 'phase-sep'));
      const chip = button(notation(move), i < step ? 'done' : '', () => navigate(i, '.move-list button[data-step="' + i + '"]'));
      chip.dataset.step = String(i);
      chip.setAttribute('aria-label', 'Move ' + (i + 1) + ', ' + turnText(move));
      if (i === step) chip.setAttribute('aria-current', 'step');
      list.append(chip);
    });
    const nav = node('div', '', 'solution-nav');
    const back = button('Previous', 'secondary', () => navigate(step - 1, '#previous'));
    back.id = 'previous';
    back.disabled = step === 0;
    const next = button(step + 1 >= total ? 'Finish' : 'Next move →', 'primary', () => navigate(step + 1, '#next'));
    next.id = 'next';
    next.disabled = done;
    nav.append(back, next);
    const turnLabel = node('div', done ? 'All ' + total + ' moves complete' : 'Move ' + (step + 1) + ' of ' + total, 'turn-label');
    if (!done && finishStart > 0) {
      turnLabel.append(node('span', step < finishStart ? 'Centres & edges' : '3×3 finish', 'phase-badge'));
    }
    results.append(turnLabel,
      node('p', done ? 'Check that each face on your cube is a solid colour.' : turnText(solution.moves[step])), nav, list);
  }

  function navigate(index, selector) {
    stopAutoplay();
    cancelAnimationFrame(animationFrame);
    previewAfterTurn = false;
    step = index;
    drawPreview();
    renderSolution();
    const target = results.querySelector(selector);
    (target?.disabled ? results.querySelector(step ? '#previous' : '#next') : target)?.focus({ preventScroll: true });
    if (solution.moves[step]) showResults();
    if (!reducedMotion.matches) playTurn();
  }

  function listItem(list, label, text) {
    const item = node('li');
    item.append(node('strong', label), document.createTextNode(' ' + text));
    list.append(item);
  }

  function describeRepair(repair) {
    if (repair.type === 'entry') return 'Rotate the ' + repair.detail + ' in this entry.';
    if (repair.type === 'twist') return 'Reorient the ' + Cube.cornerLabels[repair.slots[0]].toLowerCase() + ' corner.';
    if (repair.type === 'layout') return 'Closest solvable layout by sticker count';
    return 'Correct ' + repair.changes.length + (repair.changes.length === 1 ? ' sticker' : ' stickers');
  }

  function renderDiagnosis() {
    const badCounts = Object.entries(report.counts).filter(([, count]) => count !== 4);
    const twistsOnly = !report.faults.length && !badCounts.length && report.twist !== 0;
    results.replaceChildren(status('Impossible layout', true), node('h3', twistsOnly ? 'Corner twist mismatch' : 'Check the stickers and corners'));
    results.append(node('p', 'Recheck the face directions, sticker positions and colour scheme against your cube.'));
    const faults = node('ul', '', 'result-faults');
    for (const [colour, count] of badCounts) {
      diagnosisItem(faults, colours[colour][0], count + ' entered, 4 expected.', {
        colour,
        facelets: stickers.flatMap((sticker, index) => sticker === colour ? [index] : []),
        guidance: 'Compare the highlighted entries with the physical cube to find the missing or extra colour.',
      });
    }
    for (const fault of report.faults) {
      diagnosisItem(faults, Cube.cornerLabels[fault.slot], fault.type, {
        facelets: Cube.corners[fault.slot],
        guidance: 'Compare the colours and their order on this corner with the same physical piece. Check the selected colour scheme if multiple corners are flagged.',
      });
    }
    if (twistsOnly) {
      diagnosisItem(faults, 'Corner orientation', 'The corners have a combined twist that normal face turns cannot undo.', {
        guidance: 'Compare the corners with your physical cube to identify a twisted piece. Review the suggested orientation or use the options below to compare other corners.',
      });
    }
    if (faults.children.length) results.append(faults);
    const repair = alternatives[choice];
    if (!repair) return;
    results.append(node('p', alternatives.length > 1 ? 'Several corrections would make this layout solvable. Compare each suggestion with your cube to find what actually changed.' : 'Compare this possible correction with your cube before applying it.', 'compare-tip'));
    const options = node('div', '', 'candidate-list');
    alternatives.forEach((candidate, i) => {
      if (alternatives.length === 1) return;
      const title = candidate.type === 'entry' ? candidate.detail :
        candidate.type === 'twist' ? Cube.cornerNames[candidate.slots[0]] :
          candidate.changes.length + ' stickers · ' + (i + 1);
      const option = button(title, '', () => {
        stopRepairPlayback();
        choice = i;
        selectedIssue = null;
        showingCorrection = false;
        draw();
        results.querySelector('.candidate-list [aria-pressed=true]')?.focus({ preventScroll: true });
      });
      option.setAttribute('aria-label', describeRepair(candidate));
      option.setAttribute('aria-pressed', String(choice === i));
      options.append(option);
    });
    const card = node('div', '', 'repair-card');
    card.append(node('h4', describeRepair(repair)));
    const tips = {
      entry: 'Check how you held that face when you entered its colours. This changes the grid on screen only.',
      twist: 'If you know this piece was twisted, use your cube maker’s instructions to reseat it in the orientation below. Avoid forcing the piece. Other corners may also be valid candidates.',
      stickers: 'If the entry is accurate and the stickers or tiles were actually moved, compare the target colours below before restoring them. Use the manufacturer’s instructions for removable parts.',
      layout: 'Use this as a comparison guide. It minimises the number of changed squares for the selected scheme. It may differ from the original physical layout, so check the cube and the manufacturer’s colour scheme before making changes.',
    };
    card.append(node('p', tips[repair.type]));
    const changes = node('ul', '', 'changes');
    for (const index of repair.changes) {
      listItem(changes, names[faces[Math.floor(index / perFace())]] + ' ' + positionLabel(index % perFace()) + ' ·',
        colours[stickers[index]][0] + ' → ' + colours[repair.next[index]][0]);
    }
    card.append(changes);
    const actions = node('div', '', 'repair-actions');
    actions.append(button(repair.type === 'entry' ? 'Correct the entry & solve' : 'Use this layout & solve', 'secondary', () => {
      stickers = repair.next.slice();
      runCheck();
    }));
    card.append(actions);
    results.append(options, card);
  }

  function drawResults() {
    if (solution) return renderSolution();
    if (busy || solveFailed) {
      const elapsed = busy ? Math.floor((Date.now() - busyStart) / 1000) : 0;
      const heading = busy
        ? 'Checking your ' + sizeLabel() + '…' + (elapsed >= 2 ? ' (' + elapsed + 's)' : '')
        : 'Could not calculate a solution';
      const busyCopy = elapsed >= 8
        ? 'Still searching. The first solve also prepares the search tables on this device.'
        : 'The first solve prepares the search tables on this device.';
      const failedCopy = location.protocol === 'file:'
        ? 'This solver needs to run over HTTP. Serve this folder locally or open the published website.'
        : 'Your colours are still entered. Try Check & solve again.';
      results.replaceChildren(node('h3', heading), node('p', busy ? progressMessage || (size === 5
        ? '5×5 solves can take longer and use around 600 MB of memory. Keep this page open, or choose Clear to stop.'
        : busyCopy) : isolationFailed
        ? 'This browser could not prepare the 5×5 solver. Try the HTTPS site in a recent Chrome browser.'
        : failedCopy));
      return;
    }
    if (report && !report.missing) return size > 2 ? renderLargeDiagnosis() : renderDiagnosis();
    const heading = report ? 'Add the remaining ' + report.missing + (report.missing === 1 ? ' sticker' : ' stickers') : 'Ready when you are';
    results.replaceChildren(node('h3', heading), node('p', 'Enter all ' + stickers.length + ' stickers to check the layout and get the turns.' + (size === 5 ? ' Each fixed centre defines a face colour. Solving can use around 600 MB of memory.' : '')));
    results.append(button('Try a twisted-corner example', 'text-button demo-link', () => example(true)));
  }

  function draw() {
    drawEntry();
    drawPreview();
    drawIssuePreview();
    drawResults();
  }

  replay.addEventListener('click', () => {
    stopAutoplay();
    playTurn();
  });
  autoplayBtn?.addEventListener('click', () => {
    if (!solution?.moves.length) return;
    if (autoplaying) {
      stopAutoplay();
      return;
    }
    if (step >= solution.moves.length) step = 0;
    autoplaying = true;
    autoplayBtn.textContent = '⏸ Pause';
    drawPreview();
    renderSolution();
    playTurn();
  });

  // Drag-to-orbit 3D camera on canvas (click without drag replays the current turn)
  let drag = null;
  let dragged = false;
  canvas.addEventListener('pointerdown', event => {
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, yaw, pitch };
    dragged = false;
    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add('dragging');
  });
  canvas.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (Math.hypot(dx, dy) > 4) dragged = true;
    if (!dragged) return;
    if (repairFrame) stopRepairPlayback();
    yaw = drag.yaw - dx * 0.011;
    pitch = Math.max(-1.15, Math.min(1.15, drag.pitch + dy * 0.011));
    drawPreview();
  });
  function endDrag(event) {
    if (!drag || event.pointerId !== drag.id) return;
    drag = null;
    canvas.classList.remove('dragging');
    if (!dragged && solution?.moves[step]) {
      stopAutoplay();
      playTurn();
    }
  }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  resetViewBtn?.addEventListener('click', () => {
    stopRepairPlayback();
    yaw = paintCube.DEFAULT_YAW ?? 0.6907;
    pitch = paintCube.DEFAULT_PITCH ?? 0.5529;
    drawPreview();
  });

  reducedMotion.addEventListener('change', () => {
    cancelAnimationFrame(animationFrame);
    stopRepairPlayback();
    drawPreview();
    drawIssuePreview();
  });
  byId('solve').addEventListener('click', () => {
    runCheck();
    if (report?.missing) {
      const index = stickers.findIndex(colour => !colour);
      focusFace(faces[Math.floor(index / perFace())]);
      tiles[index].focus();
    }
  });
  byId('example').addEventListener('click', () => {
    pushHistory();
    example(false);
  });
  byId('clear').addEventListener('click', () => {
    pushHistory();
    stickers = emptyStickers(size);
    resetResult();
    focusFace('F');
    draw();
  });
  byId('fill-face')?.addEventListener('click', () => {
    pushHistory();
    const start = faces.indexOf(activeFace) * perFace();
    for (let i = start; i < start + perFace(); i++) stickers[i] = selected;
    resetResult();
    draw();
  });
  byId('fill-solved')?.addEventListener('click', () => {
    pushHistory();
    const ref = size % 2 === 1 ? standard : scheme;
    stickers = ref.flatMap(colour => Array(perFace()).fill(colour));
    resetResult();
    draw();
  });
  function performUndo() {
    if (!undoStack.length) return;
    redoStack.push(stickers.slice());
    stickers = undoStack.pop();
    resetResult();
    draw();
  }
  function performRedo() {
    if (!redoStack.length) return;
    undoStack.push(stickers.slice());
    stickers = redoStack.pop();
    resetResult();
    draw();
  }
  undoBtn?.addEventListener('click', performUndo);
  redoBtn?.addEventListener('click', performRedo);

  // Keyboard shortcuts for colour selection, undo/redo, and solution playback
  document.addEventListener('keydown', event => {
    const tag = event.target?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) performRedo(); else performUndo();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      performRedo();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const upper = event.key.toUpperCase();
    if (['W', 'Y', 'R', 'O', 'G', 'B'].includes(upper)) {
      selected = upper;
      drawPalette();
      return;
    }
    if (event.key === '0' || event.key === 'Backspace' || event.key === 'Delete') {
      selected = '';
      drawPalette();
      return;
    }
    if (solution?.moves.length) {
      if (event.key === 'ArrowRight' && step < solution.moves.length) {
        event.preventDefault();
        navigate(step + 1, '#next');
      } else if (event.key === 'ArrowLeft' && step > 0) {
        event.preventDefault();
        navigate(step - 1, '#previous');
      } else if (event.key === ' ') {
        event.preventDefault();
        autoplayBtn?.click();
      }
    }
  });

  // Camera face scanner (getUserMedia + N×N grid sampling + HSV/RGB classification)
  const scannerDialog = byId('scanner-dialog');
  const scannerVideo = byId('scanner-video');
  const scannerOverlay = byId('scanner-overlay');
  const scannerStatus = byId('scanner-status');
  const scannerTitle = byId('scanner-title');
  const scannerHint = byId('scanner-hint');
  const scannerCapture = byId('scanner-capture');
  let scannerRequest = 0;
  let scannerStream = null;
  let scannerFrame = 0;
  let scannerDetected = [];
  const sampleCanvas = document.createElement('canvas');
  const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });

  function classifyRgb(r, g, b) {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn), d = max - min;
    const s = max === 0 ? 0 : d / max;
    const v = max;
    if (s < 0.24 && v > 0.52) return 'W';
    let h = 0;
    if (d !== 0) {
      if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
      else if (max === gn) h = ((bn - rn) / d + 2) * 60;
      else h = ((rn - gn) / d + 4) * 60;
    }
    if (h >= 195 && h < 265) return 'B';
    if (h >= 85 && h < 175) return 'G';
    if (h >= 44 && h < 85) return 'Y';
    if (h >= 14 && h < 44) return 'O';
    return 'R';
  }

  function stopScanner() {
    scannerRequest++;
    cancelAnimationFrame(scannerFrame);
    scannerFrame = 0;
    if (scannerStream) {
      scannerStream.getTracks().forEach(track => track.stop());
      scannerStream = null;
    }
    if (scannerVideo) scannerVideo.srcObject = null;
    if (scannerDialog?.open) scannerDialog.close();
  }

  function drawScannerLoop() {
    if (!scannerStream || !scannerOverlay || !scannerVideo) return;
    const octx = scannerOverlay.getContext('2d');
    const ow = scannerOverlay.width;
    const oh = scannerOverlay.height;
    octx.clearRect(0, 0, ow, oh);
    const pad = Math.round(ow * 0.12);
    const box = ow - pad * 2;
    const cell = box / size;
    const detected = [];
    if (scannerVideo.readyState >= 2 && sampleCtx) {
      const vw = scannerVideo.videoWidth;
      const vh = scannerVideo.videoHeight;
      const side = Math.min(vw, vh);
      const sx = (vw - side) / 2;
      const sy = (vh - side) / 2;
      sampleCanvas.width = ow;
      sampleCanvas.height = oh;
      sampleCtx.drawImage(scannerVideo, sx, sy, side, side, 0, 0, ow, oh);
      for (let row = 0; row < size; row++) {
        for (let col = 0; col < size; col++) {
          const cx = Math.round(pad + (col + 0.5) * cell);
          const cy = Math.round(pad + (row + 0.5) * cell);
          const half = Math.max(2, Math.floor(cell * 0.18));
          const img = sampleCtx.getImageData(cx - half, cy - half, half * 2, half * 2).data;
          let r = 0, g = 0, b = 0, count = 0;
          for (let p = 0; p < img.length; p += 4) { r += img[p]; g += img[p + 1]; b += img[p + 2]; count++; }
          detected.push(classifyRgb(r / count, g / count, b / count));
        }
      }
      scannerDetected = detected;
      scannerCapture.disabled = false;
    }
    octx.strokeStyle = 'rgba(202, 255, 115, 0.9)';
    octx.lineWidth = 2;
    octx.strokeRect(pad, pad, box, box);
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        const x = pad + col * cell;
        const y = pad + row * cell;
        octx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        octx.lineWidth = 1;
        octx.strokeRect(x, y, cell, cell);
        const code = scannerDetected[row * size + col];
        if (code) {
          octx.fillStyle = colours[code][1];
          octx.beginPath();
          octx.arc(x + cell / 2, y + cell / 2, Math.max(6, cell * 0.18), 0, Math.PI * 2);
          octx.fill();
          octx.strokeStyle = '#090d16';
          octx.lineWidth = 2;
          octx.stroke();
        }
      }
    }
    scannerFrame = requestAnimationFrame(drawScannerLoop);
  }

  byId('scan-face')?.addEventListener('click', async () => {
    const [above, right] = edgeGuides[activeFace];
    if (scannerTitle) scannerTitle.textContent = 'Scan ' + names[activeFace] + ' (' + activeFace + ') face';
    if (scannerHint) scannerHint.textContent = above + ' edge at the top, ' + right + ' edge on the right. Align the face inside the grid.';
    if (scannerStatus) scannerStatus.textContent = 'Starting camera…';
    scannerDetected = [];
    scannerCapture.disabled = true;
    scannerDialog.showModal();
    if (!navigator.mediaDevices?.getUserMedia) {
      scannerStatus.textContent = 'Camera scanning requires a secure HTTPS browser with camera access.';
      return;
    }
    const request = ++scannerRequest;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      if (request !== scannerRequest || !scannerDialog.open) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      scannerStream = stream;
      scannerVideo.srcObject = stream;
      if (scannerStatus) scannerStatus.textContent = 'Live preview ready. Tap Capture face when dots match.';
      drawScannerLoop();
    } catch {
      if (request !== scannerRequest || !scannerDialog.open) return;
      if (scannerStatus) scannerStatus.textContent = 'Could not access the camera. Check browser permissions or enter colours manually.';
    }
  });
  scannerCapture.addEventListener('click', () => {
    if (scannerDetected.length === perFace()) {
      pushHistory();
      const start = faces.indexOf(activeFace) * perFace();
      for (let i = 0; i < perFace(); i++) stickers[start + i] = scannerDetected[i];
      resetResult();
      draw();
    }
    stopScanner();
  });
  byId('scanner-cancel')?.addEventListener('click', stopScanner);
  byId('scanner-close')?.addEventListener('click', stopScanner);
  scannerDialog?.addEventListener('cancel', stopScanner);

  sizeButtons.forEach(button => button.addEventListener('click', () => {
    const nextSize = Number(button.dataset.size);
    if (size === nextSize) return;
    drafts.set(size, { stickers, scheme, selected, activeFace });
    undoStack.length = 0;
    redoStack.length = 0;
    const wasBusy = busy;
    resetResult();
    if (wasBusy) {
      worker?.terminate();
      worker = undefined;
    }
    size = nextSize;
    const draft = drafts.get(size);
    stickers = draft?.stickers ?? emptyStickers(size);
    scheme = draft?.scheme ?? standard.slice();
    selected = draft?.selected ?? 'W';
    schemeInputs.forEach((input, index) => { input.value = scheme[index]; });
    document.body.classList.toggle('face-by-face', size > 2);
    document.body.dataset.cubeSize = String(size);
    net.style.setProperty('--cube-size', size);
    byId('scheme-details').hidden = size % 2 === 1;
    if (shorterWrap) shorterWrap.hidden = size !== 5;
    facePicker.hidden = size === 2;
    net.setAttribute('aria-label', size > 2 ? 'Sticker grid for selected face' : 'Unfolded cube faces');
    byId('cube-size-title').textContent = size + '×' + size + ' cube.';
    sizeButtons.forEach(tab => tab.setAttribute('aria-pressed', String(tab === button)));
    buildFaces();
    focusFace(draft?.activeFace ?? 'F');
    drawPalette();
    draw();
  }));
  buildFaces();
  focusFace(activeFace);
  drawPalette();
  draw();
  if (isSecureContext && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('isolation-sw.js', { scope: './' }).catch(() => {});
  }
  let resume;
  try { resume = sessionStorage.getItem('cube-isolation-resume'); } catch {}
  if (resume) {
    sessionStorage.removeItem('cube-isolation-resume');
    try {
      const data = JSON.parse(resume);
      for (const [cubeSize, draft] of data.drafts) drafts.set(cubeSize, draft);
      const initialDraft = drafts.get(size);
      if (initialDraft) ({ stickers, scheme, selected, activeFace } = initialDraft);
      document.querySelector('[data-size="5"]').click();
      if (shorterMode) shorterMode.checked = Boolean(data.shorter);
      if (crossOriginIsolated) checkLargeCube(data.example);
      else {
        isolationFailed = true;
        solveFailed = true;
        drawResults();
      }
    } catch {
      resetResult();
      draw();
    }
  }
})();
