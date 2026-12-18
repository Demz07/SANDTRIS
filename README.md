# SANDTRIS

A static, vanilla-JavaScript sand-physics Tetris game. There is no build step.

## Run

Serve the repository root with any static HTTP server, for example:

```sh
python3 -m http.server 8000 --bind 0.0.0.0
```

Open `http://localhost:8000`.

## Power clear

Each power cycle randomly selects a target color, avoiding the previous target when another active color is available. Matching landings of that color charge the power meter by 5; wall-to-wall bridge clears retain their separate 25-point charge. The HUD uses four recessed 25-point blocks (100 total), with each 5-point match filling 20% of a block. NEXT, NEXT NEXT, and HOLD previews use the same full-strength grain shading as the in-game blocks. A correct target-color landing sends a cosmetic canvas copy of the whole newly landed piece from the landing area to the HUD; its textured sand grains arc and stagger into the appropriate block, which then fills from bottom to top and pulses. Bridge clears likewise send a cosmetic copy of every cleared bridge grain. Bridge particles keep the bridge's original sand colors, while every HUD block fill uses the current match/target color. Grain count is cosmetic: +5 always applies 20% of a 25-point block and +25 applies one full block, splitting correctly at boundaries regardless of particle count. Match flights leave the landed board sand in place; bridge snapshots are taken before the normal clear. The power clear removes only grains of the current target color; every other color remains on the canvas. Wrong-color and unmatched landings do not charge or animate the meter. The target is guaranteed in the next two previews and highlighted in the HUD and queue while the meter fills. At 100%, all four blocks pulse. Land that color on a matching pile to mark the clear ready; the target-color clear starts only after the sand physics has settled and any normal clear animation has finished. Wrong-color matched landings do not charge or activate the objective, and a successful clear keeps the 500-point bonus. Reduced-motion preferences skip the particle flight.

## Tests

Run the engine, input, markup, and responsive-layout regressions with Node:

```sh
node --test tests/*.test.mjs
```

For browser smoke coverage, start the server above in another terminal, then run:

```sh
npm install --no-save playwright
npx playwright install chromium
node tests/browser-responsive.cjs
```

The browser checks cover portrait and short-landscape phone layouts, compact overlays on short screens, unchanged desktop control ordering, keyboard and touch input, a live color-gated target-only power clear with surviving non-target sand, match and whole-bridge flight arrival, source-versus-fill colors, exact boundary fills, reset cancellation, wrong/unmatched landings, and reduced motion. Set `SANDTRIS_URL` if the server uses a different address, or `CHROMIUM_EXECUTABLE_PATH` to use an existing Chromium binary.
