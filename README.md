# Event Loop, step by step

An animated, step-by-step visualizer of the JavaScript event loop: call stack, Web APIs, microtask queue and task (macrotask) queue. Walk through each example one step at a time and watch callbacks travel between the zones while promises change state.

**Live site:** https://mredwardlik.github.io/event-loop/

The site content (UI, step narration, explanations) is in Russian.

## What's inside

19 examples:

- **Event loop tasks**: microtask vs task queues, infinite microtask recursion, two `then`/`catch` chains (`1 2 7 4 8`), `async/await`, `setInterval` with `finally`.
- **10 JavaScript Promise interview questions**: from the `Promise` constructor to mixing microtasks and tasks.
- **Node.js**: `process.nextTick`, promises, `setImmediate` and `setTimeout` inside an I/O callback, with the timers → poll → check phases.

Click any promise to inspect its internal slots: `[[PromiseState]]`, `[[PromiseResult]]` and both reaction lists. It shows that a subscription is stored in the parent promise, not in the new one.

Link to an example with a hash: `#el-5`, `#int-10`, `#node-1`. Open it at a given step with `?step=12#el-7`.

## How it works

The steps are not written by hand. `src/engine.mjs` runs the **original source of each example** in `node:vm` with fake `Promise`, `setTimeout`, `setInterval`, `queueMicrotask`, `console`, `process.nextTick`, `setImmediate` and `fs.readFile`. Every call records a snapshot: the stack, the queues, pending Web API work, the console, the state of every promise and the current source line. Before running, `async function` declarations are rewritten into generators (`await` becomes `yield`), so every suspension and resumption is visible.

The fake `Promise` follows the spec: reaction records, pass-through jobs for links without a matching handler, the extra adoption job when a handler returns a promise, and the extra ticks of `finally`.

The build checks every example three ways: the expected answer, a real run in Node.js and the simulator output must all match, otherwise the build fails. CI runs the same check on every push.

Two examples (`el-5` and `el-6`) have hand-written steps with more detailed narration: see `src/curated.mjs`.

## Project layout

```
index.html, styles.css, app.js   the page and the step player
data/examples.js                 generated steps (do not edit by hand)
src/engine.mjs                   event loop simulator
src/examples.mjs                 examples: source, expected output, explanation
src/curated.mjs                  hand-written steps for two examples
scripts/build.mjs                build and verification against Node.js
```

## Adding an example

1. Add an entry to `src/examples.mjs` with `id`, `group`, `title`, `code`, `expected` and `summary`. Set `capLogs` for examples that never finish and `mode: 'node'` for Node.js-specific ones.
2. Run `npm run build` to record the steps and verify the output.
3. Open `index.html` in a browser.

Requires Node.js 20 or newer. No dependencies.
