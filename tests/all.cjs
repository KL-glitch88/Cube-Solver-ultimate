const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const root = path.resolve(__dirname, '..');
const Cube = require(path.join(root, 'cube.js'));
const modelAPI = require(path.join(root, 'vendor/nxn-model.js'));
const std = Cube.standard;

// 1. 2x2 solver & repairs
assert.deepEqual(Cube.solve(Cube.solved(std), std), []);
const moves2 = ['U', 'U2', "U'", 'R', 'R2', "R'", 'F', 'F2', "F'", 'D', 'D2', "D'", 'L', 'L2', "L'", 'B', 'B2', "B'"];
let seed = 42;
const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
for (let t = 0; t < 25; t++) {
  let state = Cube.solved(std);
  for (let m = 0; m < 12; m++) state = Cube.move(state, moves2[Math.floor(rand() * moves2.length)]);
  const sol = Cube.solve(state, std);
  assert.ok(sol && sol.length <= 11);
  const end = sol.reduce(Cube.move, state);
  for (let f = 0; f < 6; f++) assert.equal(new Set(end.slice(f * 4, f * 4 + 4)).size, 1);
}
console.log('PASS: 2x2 solver (25 scrambles)');

// 2. cube-view.js orbit camera & roundRect fallback
const viewCtx = vm.createContext({ Cube, Math, Map, Array, Number, String, globalThis: {} });
viewCtx.globalThis = viewCtx;
vm.runInContext(fs.readFileSync(path.join(root, 'cube-view.js'), 'utf8'), viewCtx);
assert.deepEqual(viewCtx.paintCube.visibleFaces().sort(), ['F', 'R', 'U']);
assert.deepEqual(viewCtx.paintCube.visibleFaces(Math.PI + 0.6907, -0.5529).sort(), ['B', 'D', 'L']);
const mockCtx = {
  canvas: { width: 720, height: 490 },
  save() {}, restore() {}, setTransform() {}, clearRect() {}, beginPath() {}, closePath() {},
  moveTo() {}, lineTo() {}, quadraticCurveTo() {}, arc() {}, arcTo() {}, fill() {}, stroke() {},
  translate() {}, scale() {}, fillRect() {}, fillText() {},
  measureText: () => ({ width: 24 }),
  createRadialGradient: () => ({ addColorStop() {} }),
  createLinearGradient: () => ({ addColorStop() {} }),
};
viewCtx.paintCube(mockCtx, std.flatMap(c => Array(25).fill(c)), {
  size: 5, move: { face: 'D', from: 1, to: 2, turns: 2, notation: 'Dw2' },
  fraction: 0.5, yaw: Math.PI + 0.6, pitch: -0.5,
});
console.log('PASS: cube-view.js orbit camera & roundRect fallback');

// 3. 3x3 & 4x4 worker: solves, table reuse, 1-sticker typo & 2-sticker swap repairs
const responses4 = [];
const w4Ctx = vm.createContext({
  console, performance, Date, Math,
  Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array,
  Array, Object, Map, Set, String, Number, Boolean, Error, RangeError, TypeError,
  self: { postMessage: msg => responses4.push(msg) },
});
vm.runInContext(fs.readFileSync(path.join(root, 'solver4-worker.js'), 'utf8'), w4Ctx);
const call4 = payload => {
  responses4.length = 0;
  w4Ctx.self.onmessage({ data: payload });
  return responses4[0];
};

const r3 = call4({ id: 1, size: 3, stickers: Array(54).fill(''), scheme: std, example: 'scrambled' });
assert.ok(!r3.failed && !r3.errors && r3.moves.length > 0);
// 3x3 1-sticker typo repair
const typo3 = r3.stickers.slice();
typo3[0] = typo3[0] === 'W' ? 'R' : 'W';
const r3Typo = call4({ id: 2, size: 3, stickers: typo3, scheme: std });
assert.ok(r3Typo.repairs.some(r => r.label === 'Correct 1 sticker' && r.changes.length === 1));
// 3x3 2-sticker swap repair
const swap3 = std.flatMap(c => Array(9).fill(c));
[swap3[0], swap3[9]] = [swap3[9], swap3[0]];
const r3Swap = call4({ id: 3, size: 3, stickers: swap3, scheme: std });
assert.ok(r3Swap.repairs.some(r => r.label === 'Swap 2 stickers' && r.changes.length === 2));
console.log('PASS: 3x3 solver + 1-sticker typo & 2-sticker swap repairs');

const r4 = call4({ id: 4, size: 4, stickers: Array(96).fill(''), scheme: std, example: 'scrambled' });
assert.ok(!r4.failed && !r4.errors && r4.moves.length > 0);
// 4x4 1-sticker typo repair
const typo4 = r4.stickers.slice();
typo4[0] = typo4[0] === 'W' ? 'R' : 'W';
const r4Typo = call4({ id: 5, size: 4, stickers: typo4, scheme: std });
assert.ok(r4Typo.repairs.some(r => r.label === 'Correct 1 sticker' && r.changes.length === 1));
// 4x4 2-sticker swap repair
const swap4 = std.flatMap(c => Array(16).fill(c));
[swap4[0], swap4[16]] = [swap4[16], swap4[0]];
const r4Swap = call4({ id: 6, size: 4, stickers: swap4, scheme: std });
assert.ok(r4Swap.repairs.some(r => r.label === 'Swap 2 stickers' && r.changes.length === 2));
console.log('PASS: 4x4 solver + 1-sticker typo & 2-sticker swap repairs');

// 4. 5x5 worker: 1-sticker typo & 2-sticker swap repairs (no WASM needed for validation/repairs)
let cb5;
const w5Ctx = vm.createContext({
  self: { name: '', crossOriginIsolated: true, postMessage: d => { if (!d.progress) cb5(d); } },
  console, performance, SharedArrayBuffer,
  importScripts(name) { if (name.endsWith('nxn-model.js')) w5Ctx.NxNModel = modelAPI; },
  fetch: async () => ({ ok: false }),
});
vm.runInContext(fs.readFileSync(path.join(root, 'solver5-worker.js'), 'utf8'), w5Ctx);
const call5 = (stickers) => new Promise((res, rej) => {
  cb5 = res;
  w5Ctx.self.onmessage({ data: { id: 1, stickers } }).catch(rej);
});

(async () => {
  const s5 = modelAPI.solvedState(5);
  const typo5 = s5.slice();
  typo5[0] = 'R';
  const r5Typo = await call5(typo5);
  assert.ok(r5Typo.repairs.some(r => r.label === 'Correct 1 sticker' && r.changes.length === 1));

  const swap5 = s5.slice();
  [swap5[0], swap5[25]] = [swap5[25], swap5[0]];
  const r5Swap = await call5(swap5);
  assert.ok(r5Swap.repairs.some(r => r.label === 'Swap 2 stickers' && r.changes.length === 2));
  console.log('PASS: 5x5 1-sticker typo & 2-sticker swap repairs');
})().catch(err => { console.error(err); process.exitCode = 1; });
