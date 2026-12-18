# SANDTRIS

A static, vanilla-JavaScript sand-physics Tetris game. There is no build step.

## Run

Serve the repository root with any static HTTP server, for example:

```sh
python3 -m http.server 8000 --bind 0.0.0.0
```

Open `http://localhost:8000`.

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

The browser checks cover portrait and short-landscape phone layouts, compact overlays on short screens, unchanged desktop control ordering, keyboard and touch input, and a live full-meter screen clear. Set `SANDTRIS_URL` if the server uses a different address, or `CHROMIUM_EXECUTABLE_PATH` to use an existing Chromium binary.
