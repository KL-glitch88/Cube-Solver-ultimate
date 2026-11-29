/* gullicube (MPL-2.0) with the MIT-licensed NxNModel.
 * See vendor/gullicube/NOTICE.md and vendor/LICENSE-nxn-model.txt. */
importScripts('vendor/gullicube/gullicube.js');
if (self.name !== 'em-pthread') {
  importScripts('vendor/nxn-model.js');
  const model = NxNModel.build(5);
  const pieces = NxNModel.pieces(5);
  const files = ['fast6', 'p8s10', 'diag2', 'mid2', 'wing3', 'pair3', 'diag3', 'mid3'];
  const validate = stickers => NxNModel.validate(5, stickers);
  const apply = (stickers, token) => {
    const normalized = NxNModel.normalize(5, token);
    if (!normalized) throw new Error('Unrecognised move');
    return NxNModel.applyPerm(stickers, model.moves[normalized].perm);
  };

  function repairs(stickers, errors, marks = []) {
    const seen = new Set();
    const candidates = [];
    const add = (label, next) => {
      const key = next.join('');
      if (seen.has(key) || !validate(next).ok) return false;
      seen.add(key);
      const changes = next.flatMap((colour, i) => colour === stickers[i] ? [] : [i]);
      if (!changes.length) return false;
      candidates.push({ label, next, changes });
      return true;
    };
    for (let face = 0; face < 6; face++) {
      let rotated = stickers.slice();
      for (let turns = 1; turns < 4; turns++) {
        const previous = rotated.slice();
        for (let row = 0; row < 5; row++) {
          for (let column = 0; column < 5; column++) {
            rotated[face * 25 + column * 5 + 4 - row] = previous[face * 25 + row * 5 + column];
          }
        }
        add(NxNModel.FACES[face] + ' face · rotate entry ' + turns * 90 + '° clockwise', rotated.slice());
      }
    }
    if (errors.includes('v.twist')) {
      pieces.corners.forEach((indices, corner) => {
        for (const shift of [1, 2]) {
          const next = stickers.slice();
          indices.forEach((index, i) => { next[index] = stickers[indices[(i + shift) % 3]]; });
          add('Reorient the ' + NxNModel.CORNER_C[corner] + ' corner', next);
        }
      });
    }
    if (errors.includes('v.flip')) {
      pieces.mid.forEach(([a, b], edge) => {
        const next = stickers.slice();
        [next[a], next[b]] = [next[b], next[a]];
        add('Reorient the ' + NxNModel.EDGE_C[edge] + ' edge', next);
      });
    }
    // Single-sticker typo repair when counts are off by ±1
    const counts = {};
    for (const c of stickers) counts[c] = (counts[c] || 0) + 1;
    const extra = Object.keys(counts).filter(c => counts[c] === 26);
    const missing = Object.keys(NxNModel.COLORS).filter(c => (counts[c] || 0) === 24);
    if (extra.length === 1 && missing.length === 1 && Object.values(counts).filter(n => n !== 25).length <= 2) {
      let found = 0;
      for (let i = 0; i < stickers.length && found < 6; i++) {
        if (stickers[i] !== extra[0]) continue;
        const next = stickers.slice();
        next[i] = missing[0];
        if (add('Correct 1 sticker', next)) found++;
      }
    }
    // Two-sticker swap repair among flagged positions
    const uniqueMarks = [...new Set(marks)];
    if (!candidates.length && uniqueMarks.length >= 2 && uniqueMarks.length <= 24) {
      let found = 0;
      for (let i = 0; i < uniqueMarks.length && found < 6; i++) {
        for (let j = i + 1; j < uniqueMarks.length && found < 6; j++) {
          const a = uniqueMarks[i], b = uniqueMarks[j];
          if (stickers[a] === stickers[b]) continue;
          const next = stickers.slice();
          [next[a], next[b]] = [next[b], next[a]];
          if (add('Swap 2 stickers', next)) found++;
        }
      }
    }
    return candidates;
  }

  function responseErrors(report, stickers) {
    const mapping = {
      'v.cornerBad': 'invalid-corner', 'v.cornerDup': 'duplicate-corner',
      'v.edgeBad': 'invalid-edge', 'v.edgeDup': 'duplicate-edge',
      'v.wingBad': 'invalid-wing', 'v.wingFlip': 'invalid-wing', 'v.wingDup': 'duplicate-wing',
      'v.twist': 'twisted-corner', 'v.flip': 'flipped-edge', 'v.parity': 'parity',
    };
    return report.issues.filter(issue => issue.k !== 'v.hint').map(issue => {
      const { k, p, ids } = issue;
      if (k === 'v.countMoreN' || k === 'v.countLessN' || k === 'v.missing') {
        return { code: 'colour-count', colour: p.color, count: p.n ?? 0, expected: 25 };
      }
      if (k === 'v.centerOrbit') {
        return { code: 'centre-orbit', colour: p.color, count: p.n, expected: p.per, facelets: ids };
      }
      if (k === 'v.dupCenter') {
        return { code: 'duplicate-centre-colour', colour: p.color,
          facelets: Array.from({ length: 6 }, (_, f) => f * 25 + 12).filter(i => stickers[i] === p.color) };
      }
      return { code: mapping[k] ?? 'unknown-colour', facelets: ids };
    });
  }

  function playback(stickers, tokens) {
    const states = [stickers];
    const moves = tokens.map(token => {
      const normalized = NxNModel.normalize(5, token);
      const move = model.moves[normalized];
      if (!move) throw new Error('Unrecognised solution move');
      states.push(apply(states.at(-1), token));
      return { face: move.face, from: Math.min(...move.depths), to: Math.max(...move.depths),
        turns: token.endsWith('2') ? 2 : token.endsWith("'") ? 3 : 1, notation: normalized };
    });
    if (!NxNModel.isSolved(5, states.at(-1))) throw new Error('Solution verification failed');
    return { stickers, states, moves };
  }

  self.onmessage = async ({ data }) => {
    const { id } = data;
    const progress = message => self.postMessage({ id, progress: message });
    const fail = () => self.postMessage({ id, failed: true });
    try {
      let stickers = data.stickers.slice();
      if (data.example) {
        stickers = NxNModel.solvedState(5);
        for (const token of ['Rw', 'U', "2F'", 'Lw2', "D'", 'Bw', 'R', 'Uw2']) stickers = apply(stickers, token);
        if (data.example === 'twisted') {
          const [a, b, c] = pieces.corners[0];
          [stickers[a], stickers[b], stickers[c]] = [stickers[b], stickers[c], stickers[a]];
        }
      }
      const report = validate(stickers);
      if (!report.ok) {
        self.postMessage({ id, stickers, errors: responseErrors(report, stickers), repairs: repairs(stickers, report.errors, report.marks) });
        return;
      }
      if (NxNModel.isSolved(5, stickers)) {
        self.postMessage({ id, ...playback(stickers, []) });
        return;
      }
      if (!self.crossOriginIsolated || typeof SharedArrayBuffer === 'undefined') {
        self.postMessage({ id, needsIsolation: true });
        return;
      }
      progress('Loading the 5×5 solver…');
      const buffers = await Promise.all(files.map(async name => {
        const response = await fetch('vendor/gullicube/data/' + name + '.cls');
        if (!response.ok) throw new Error('Solver data unavailable');
        return new Uint8Array(await response.arrayBuffer());
      }));
      progress('Solving the centres and edges…');
      const output = [];
      let offset = 0;
      const module = await Gullicube({
        locateFile: file => 'vendor/gullicube/' + file,
        print: line => output.push(line),
        printErr: line => console.warn(line),
        stdin: () => offset < report.facelets.length ? report.facelets.charCodeAt(offset++) : null,
        preRun: [instance => {
          instance.FS.mkdir('/data');
          files.forEach((name, i) => instance.FS.writeFile('/data/' + name + '.cls', buffers[i]));
        }],
        onAbort: fail,
        onExit: code => {
          if (code !== 0) return fail();
          try {
            const tokens = output.filter(line => /^ [^ ]/.test(line)).join(' ').trim().split(/\s+/).filter(Boolean);
            self.postMessage({ id, ...playback(stickers, tokens) });
          } catch (error) {
            console.error(error);
            fail();
          }
        },
      });
      const args = ['5', '-f', '-o', '-t', '1', '--fast'];
      // Compare complete solutions at beam widths 1, 2, and 4 using the bundled tables.
      if (data.shorter) args.push('-2', '--whole', '-b', '4');
      module.callMain(args);
    } catch (error) {
      console.error(error);
      fail();
    }
  };
}
