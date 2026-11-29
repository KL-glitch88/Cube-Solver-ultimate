const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');
const root = path.resolve(__dirname, '..');
const modelAPI = require('../vendor/nxn-model.js');
const model = modelAPI.build(5);
const modulePath = path.join(root, 'vendor/gullicube/gullicube.js');
const createModule = require(modulePath);
let callback;
const context = vm.createContext({
  self: { name: '', crossOriginIsolated: true, postMessage: data => {
    if (!data.progress) callback(data);
  } },
  console, performance, SharedArrayBuffer,
  importScripts(name) {
    if (name.endsWith('nxn-model.js')) context.NxNModel = modelAPI;
    else context.Gullicube = options => createModule({
      ...options, locateFile: name => path.join(root, 'vendor/gullicube', name),
    });
  },
  async fetch(name) {
    const buffer = fs.readFileSync(path.join(root, name));
    return { ok: true, arrayBuffer: async () => buffer };
  },
});
vm.runInContext(fs.readFileSync(path.join(root, 'solver5-worker.js'), 'utf8'), context);
let serial = 0;
function check(stickers, extras = {}) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('5×5 solver timed out')), 60000);
    callback = data => { clearTimeout(timer); resolve(data); };
    context.self.onmessage({ data: { id: ++serial, stickers, ...extras } }).catch(reject);
  });
}
function apply(state, token) {
  return modelAPI.applyPerm(state, model.moves[modelAPI.normalize(5, token)].perm);
}
(async () => {
  let seed = 18;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  for (let sample = 0; sample < 3; sample++) {
    let stickers = modelAPI.solvedState(5);
    for (const token of modelAPI.randomScramble(5, random, 60)) stickers = apply(stickers, token);
    const result = await check(stickers);
    assert.ok(result.moves?.length);
    let state = stickers;
    for (const [i, move] of result.moves.entries()) {
      state = apply(state, move.notation);
      assert.equal(JSON.stringify(state), JSON.stringify(result.states[i + 1]));
    }
    assert.ok(modelAPI.isSolved(5, state));
    console.log('Scramble ' + (sample + 1) + ' solved in ' + result.moves.length + ' moves');
  }
  const solved = modelAPI.solvedState(5);
  assert.equal((await check(solved)).moves.length, 0);
  const shorter = await check([], { example: 'scrambled', shorter: true });
  assert.ok(shorter.moves?.length, 'The shorter search must solve a scrambled 5×5 with the bundled tables');
  assert.ok(modelAPI.isSolved(5, shorter.states.at(-1)));
  console.log('Shorter 5×5 search solved the example in ' + shorter.moves.length + ' moves');
  const badCount = solved.slice();
  badCount[0] = 'R';
  assert.equal((await check(badCount)).errors[0].code, 'colour-count');
  const twisted = await check([], { example: 'twisted' });
  assert.ok(twisted.errors.some(error => error.code === 'twisted-corner'));
  assert.equal(twisted.repairs.length, 8);
  assert.ok(modelAPI.validate(5, twisted.repairs[0].next).ok);
  const flipped = solved.slice();
  const [a, b] = modelAPI.pieces(5).mid[0];
  [flipped[a], flipped[b]] = [flipped[b], flipped[a]];
  const edge = await check(flipped);
  assert.ok(edge.errors.some(error => error.code === 'flipped-edge'));
  assert.equal(edge.repairs.length, 12);
  const centres = solved.slice();
  [centres[6], centres[32]] = [centres[32], centres[6]];
  assert.ok((await check(centres)).errors.some(error => error.code === 'centre-orbit'));
  context.self.crossOriginIsolated = false;
  assert.ok((await check([], { example: 'scrambled' })).needsIsolation);
  console.log('Solved input, counts, twisted-corner repair, flipped-edge repair, centre orbits and isolation checks passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
