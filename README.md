# Cube Solver

A static 2×2, 3×3, 4×4 and 5×5 Rubik's Cube solver with animated turns and diagnostics for impossible layouts.

## Test locally

Serve the repository over HTTP, for example with `python -m http.server 8000`, and open `http://localhost:8000`. Select a cube size in the header, then choose **Try an example** and **Replay turn**. Select **Try a twisted-corner example** to check the diagnostics. The 3×3 and 4×4 solvers share a web worker, which prepares its search tables on the first nontrivial solve.

## Work in Codex and Antigravity

Clone this repository and open its folder in Antigravity. In Codex, select the same GitHub repository or open the local checkout. Use separate branches and checkouts if both tools are editing at the same time. Review the changes in a pull request before merging.

## Deployment

GitHub Pages serves the static files without a build step.

## 3×3 and 4×4 engine

`solver4-worker.js` uses the MIT-licensed [MrDenzzz/cube-solver](https://github.com/MrDenzzz/cube-solver) at commit `950fa93285640b2e64431a74186513f31d43b613`. See `LICENSE-solver4.txt`.

To rebuild, check out that commit in a sibling folder called `upstream`. With esbuild 0.27.3, rename the local identifier `out` to `output` in `packages/solver-ts/src/four/edge-pairing.ts` to avoid a TypeScript parser ambiguity. Run this command from this repository:

```sh
esbuild solver4-worker.ts --bundle --platform=browser --target=es2022 --minify --alias:@cube/core=../upstream/packages/cube-core/src/index.ts --alias:@cube/solver-contracts=../upstream/packages/solver-contracts/src/index.ts --outfile=solver4-worker.js
```

## 5×5 engine and hosting

5×5 uses Tomas Rokicki's [gullicube](https://github.com/rokicki/gullicube) under MPL-2.0, compiled to WebAssembly. The unmodified build and fast-mode tables are included in `vendor/gullicube`. Its notice includes source commit and build instructions. The sticker model is from [Nei Chen's Cube Solver Lab](https://github.com/neichen/cube-solver) at commit `1e8fa85acd1012e0a7d01616990e7be39ba21028`, with the MIT licence included as `vendor/LICENSE-nxn-model.txt`.

The first 5×5 solve loads about 1.3 MB of engine and data files. Fast mode needs around 600 MB of memory. Shorter mode tries several searches with the same bundled tables and keeps the shortest solution it finds. A worker keeps the editor responsive, and Clear cancels a solve. The worker is terminated after each result to release its memory. All returned moves are applied to the sticker model and checked for six solid faces before playback.

Netlify reads `_headers` to enable WebAssembly threads. On GitHub Pages, the first nontrivial 5×5 solve may reload once to enable isolation through `isolation-sw.js`. The reload retains sticker drafts and the shorter-mode setting. A recent browser with service workers, cross-origin isolation and SharedArrayBuffer is required. The service worker caches app files for offline use, including solver data after the first download. For local testing, serve over localhost with the same headers, or use the one-time service-worker setup.

5×5 validation checks the colour totals, fixed centres, corner and edge combinations and orientations, wing edges, and centre colour counts within piece groups. It can suggest single-face entry rotations, a corner reorientation, or a middle-edge reorientation when that edit passes validation. Recheck every suggestion against the physical cube. These checks identify structural inconsistencies and do not establish what happened to the physical cube.

Run `node tests/solver5.cjs` for three 60-turn random scrambles and diagnostic checks, and `node tests/turns5.cjs` for 90 turn-animation endpoints.
