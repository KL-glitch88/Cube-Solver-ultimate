const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const modelAPI = require('../vendor/nxn-model.js');
const model = modelAPI.build(5);
const context = vm.createContext({});
for (const file of ['cube.js', 'cube-view.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
}
const colours = Object.values(context.Cube.colours).map(([name, hex]) => hex);
let polygons = [];
const canvas = { width: 720, height: 490 };
const ctx = {
  canvas,
  measureText(text) { return { width: text.length * 8 }; },
  setTransform() {}, clearRect() { polygons = []; },
  arcTo() {}, save() {}, restore() {}, translate() {}, scale() {}, fillRect() {},
  createRadialGradient() { return { addColorStop() {} }; },
  createLinearGradient() { return { addColorStop() {} }; },
  beginPath() { this.points = []; }, closePath() {}, stroke() {}, arc() {}, fillText() {},
  moveTo(x, y) { this.points.push([x,y]); },
  lineTo(x, y) { this.points.push([x,y]); },
  quadraticCurveTo(x, y, a, b) { this.points.push([x,y],[a,b]); },
  fill() {
    if (colours.includes(this.fillStyle)) polygons.push([this.fillStyle,
      this.points.map(point => point.map(Math.round).join(',')).sort()]);
  },
};
let stickers = modelAPI.solvedState(5);
for (const token of ['Rw', 'U2', "2F'", 'Lw2', 'Bw']) {
  stickers = modelAPI.applyPerm(stickers, model.moves[token].perm);
}
for (const face of 'URFDLB') {
  for (const layers of [[1,1],[2,2],[3,3],[1,2],[1,3]]) {
    for (const turns of [1,2,3]) {
      const [from, to] = layers;
      const token = (from === 1 ? (to === 1 ? face : (to === 2 ? '' : to) + face + 'w') : from + face)
        + (turns === 2 ? '2' : turns === 3 ? "'" : '');
      const move = { face, from, to, turns, notation: token };
      context.paintCube(ctx, stickers, { size: 5, move, fraction: 1 });
      const afterAnimation = JSON.stringify(polygons.sort());
      const state = modelAPI.applyPerm(stickers, model.moves[token].perm);
      context.paintCube(ctx, state, { size: 5 });
      assert.equal(polygons.length, 75);
      assert.equal(afterAnimation, JSON.stringify(polygons.sort()), token);
    }
  }
}
console.log('90 outer, inner, middle and wide turn endpoints match the sticker model');
