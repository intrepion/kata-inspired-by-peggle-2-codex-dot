# Peglight Party browser coverage

Run from the repository root with Node, npm and Chromium available:

```sh
npm ci --ignore-scripts
npm ci --prefix .github/coverage-browser --ignore-scripts
CHROMIUM_EXECUTABLE=/path/to/chromium node .github/coverage-browser/run.cjs
```

When Playwright’s pinned Chromium is already installed, omit
`CHROMIUM_EXECUTABLE`. The opt-in runner verifies that `game.js` is the pinned
TypeScript emit before serving it. It checks real keyboard and pointer input,
score updates, reset and sound in Chromium over loopback. An instrumented copy
runs the same steps, with identical source maps checked before its counters
are combined with the existing model and simulated DOM tests. This is a
coverage report, not a visual-fidelity or merge gate.
