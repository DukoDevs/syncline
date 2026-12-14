Follow `.playbook/AGENTS.md` for all engineering, Git, verification, and reporting rules.
Set `REPORTS_ROOT = ~/reports` (keep records out of this public repository; see rule 07).

## Project-Specific Rules
- Read `docs/ENGINEERING.md` before any design or code change. Decisions there (§6) are binding until superseded by an ADR in `docs/adr/`.
- **No runtime dependencies.** Every published package keeps `"dependencies": {}`. Redux, RTK, React and React Native are peer dependencies (Redux and RTK optional); our other packages (`@dukodevs/syncline`, `@dukodevs/syncline-*`) are exact-version peers. Import Redux/RTK as types only (`import type`). `npm run check:packages` enforces this.
- Output targets ES2019. No unguarded use of `structuredClone`, `crypto.randomUUID`, `crypto.getRandomValues`, `AbortSignal.timeout`, `Array.prototype.at`, `Object.hasOwn`, `BroadcastChannel`, `navigator.locks`.
- SQL in the native adapter must run on SQLite 3.9 (Android API 24): no UPSERT, `RETURNING`, window functions or JSON1.
- Changes to the protocol, storage schema or conflict semantics are tier **L**: they need an ADR, spec and vector updates, and a simulation run.
- Stack: TypeScript (strict), npm workspaces, `node:test`.
- Commands (Node 18+, run from the repo root):
  - `npm ci`: install (only TypeScript; `.npmrc` turns off peer auto-install and install scripts)
  - `npm run build`: build every package to `dist/esm` and `dist/cjs`
  - `npm test`: run all `*.test.mjs` files with `node:test` (needs a build first)
  - `npm run check`: typecheck, package rules (dependency guard), size budgets, API reports
  - `npm run verify`: all of the above, in order. Run it before every commit.
  - `npm run simulate -- --seeds 10000`: the deterministic simulation (needs a build first). Replay one failure with `-- --seed <n> --verbose`. `npm test` runs 200 seeds.
  - `npm run simulate -- --seeds 2000 --http --sqlite`: the same over a real HTTP server and SQLite (Node 22.13+). Run it after changing the server or a store.
  - `npm run conformance`: run the protocol scenarios over HTTP, against the reference server or `-- --url <server>`.
  - `npm run bench`: how costs grow with data size. Run it after changing the engine or a store.
  - `npm run compat:redux`: check the Redux binding against real RTK 1.9 and 2.x, installed in isolated folders. Run it after changing `@dukodevs/syncline-redux`.
  - `npm run test:browsers -- chrome firefox ios`: IndexedDB in real browsers, with several tabs and killed processes. Run it after changing `@dukodevs/syncline-storage-indexeddb` or how engines share data.
  - `npm run test:native -- ios` (or `android`): the native SQLite module in a generated React Native app. Needs Xcode or a running emulator. Run it after changing `@dukodevs/syncline-storage-sqlite` or `@dukodevs/syncline/sql`.
  - `npm run test:examples`: install the examples from packed packages and check them (the web one in headless Chrome against the example server), and the starter from npm (type-check, bundle, and its self-test against the starter server). Run it after changing a public API, the examples or the starter.
  - `npm run test:starter -- android` (or `ios`): the starter's self-test on a simulator or emulator, hands-free. Build and install the app first (`npx expo run:android --no-bundler` in `starter/app`). CI runs it after the native build.
  - `npm run social-card`: render `docs/social-card.png`, the preview image for links to the docs site. Run it after changing the tagline.
  - `node scripts/bump-starter.mjs <version>`: point `starter/` at a version once it is on npm (docs/RELEASING.md).
  - `npm run pack`: pack every package into `.packs/`, as npm would publish it. The examples install from there.
  - `npm run demo:gif`: record `docs/demo.gif` from the web example in two headless Chromes. Run it after a visible change to the web example.
  - `npm run docs`: build the documentation website into `site/` (GitHub Pages deploys it from `main`). `npm run docs:check` (part of `npm run check`) fails on a link to a missing file or heading.
  - `npm run example:server`: the sync server the examples use, on port 8787 (Node 22.13+).
  - `node scripts/release.mjs <version>`: prepare a release; the steps are in `docs/RELEASING.md`. Publishing happens only from CI, on a tag, after the user approves.
  - `npm run api:update`: rewrite `api/*.api.md` after an intended public API change
- New decisions go in `docs/adr/` (copy `0000-template.md`).
