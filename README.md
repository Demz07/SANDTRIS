# SANDTRIS

A static, vanilla-JavaScript sand-physics Tetris game. There is no build step.

## Run

Serve the repository root with any static HTTP server, for example:

```sh
python3 -m http.server 8000 --bind 0.0.0.0
```

Open `http://localhost:8000`.

## Power clear

Matched landings charge the power meter by 5, and wall-to-wall bridge clears charge it by 25. At 100%, the meter arms a randomly selected color objective instead of clearing automatically. Each new objective avoids the previous target color when another active color is available. The requested color is guaranteed in the next two previews and highlighted in the HUD and queue. Land that color on a matching pile to activate the screen clear; wrong or unmatched landings leave the objective armed. A successful clear keeps the 500-point bonus.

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

The browser checks cover portrait and short-landscape phone layouts, compact overlays on short screens, unchanged desktop control ordering, keyboard and touch input, and a live color-gated power clear. Set `SANDTRIS_URL` if the server uses a different address, or `CHROMIUM_EXECUTABLE_PATH` to use an existing Chromium binary.
