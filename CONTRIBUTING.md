# Contributing to Syncline

Thank you for helping. Bug reports, documentation fixes, backend reports ("it works with my server") and code are all welcome.

## Before you start

- **Questions and ideas** go in [GitHub Discussions](https://github.com/DukoDevs/syncline/discussions). **Bugs** go in [issues](https://github.com/DukoDevs/syncline/issues/new/choose), with the smallest example that shows the problem.
- **Security problems** must not be reported in public. See [SECURITY.md](SECURITY.md).
- For anything larger than a small fix, open an issue first so we can agree on the approach before you write the code.
- Read [docs/ENGINEERING.md](docs/ENGINEERING.md). The decisions in its §6 and in [docs/adr/](docs/adr/README.md) are binding until a new ADR replaces them.

## Ground rules

These rules keep the project small and long-lived. Pull requests that break them cannot be merged, whatever their other merits.

1. **No runtime dependencies.** Every published package keeps `"dependencies": {}`. Redux, React and React Native are peer dependencies; Redux and RTK are imported as types only. `npm run check:packages` enforces this.
2. **No new development dependencies** without an ADR. Today the only one is TypeScript.
3. **Output stays ES2019.** No unguarded use of newer built-ins such as `structuredClone`, `crypto.randomUUID`, `Object.hasOwn` or `BroadcastChannel`.
4. **SQL must run on SQLite 3.9** (Android 7): no UPSERT, `RETURNING`, window functions or JSON1.
5. **Changes to the protocol, the storage schema or conflict behaviour** need an ADR, updates to `spec/PROTOCOL.md` and its vectors, and a simulation run. The protocol is v1 and may only change additively.

## Setting up

You need Node 18 or later (22.13 or later for the SQLite server tests) and Git.

```bash
git clone --recurse-submodules https://github.com/DukoDevs/syncline.git
cd syncline
npm ci
npm run verify
```

`npm run verify` builds every package, runs the tests (including 200 simulation seeds), type-checks, and checks package rules, size budgets and API reports. Run it before every commit.

| When you change | Also run |
|---|---|
| Sync behaviour, the engine or a store | `npm run simulate -- --seeds 2000` and `npm run bench` |
| The server or a server store | `npm run simulate -- --seeds 2000 --http --sqlite` and `npm run conformance` |
| `@dukodevs/syncline-redux` | `npm run compat:redux` |
| `@dukodevs/syncline-storage-indexeddb` | `npm run test:browsers -- chrome` (and `firefox` if you have it) |
| `@dukodevs/syncline-storage-sqlite` or `/sql` | `npm run test:native -- ios` or `android` |
| A public API or an example | `npm run test:examples`, then `npm run api:update` if the API change is intended |
| The docs | `npm run docs:check` |

A failing simulation seed replays exactly: `npm run simulate -- --seed <n> --verbose`.

## Making the change

- Work on a branch. Keep one change per pull request.
- Add or update tests. A change to sync behaviour needs a simulation scenario or seed that would have caught the bug.
- Update the docs and type comments that describe what you changed.
- Pull request titles follow [Conventional Commits](https://www.conventionalcommits.org), for example `fix(redux): keep optimistic writes after hydration`. Pull requests are squash-merged, so the title becomes the commit message, and the [changelog](CHANGELOG.md) is drafted from those titles at release time: write them for users.
- The pull request template asks what you checked and what you could not verify. Please fill it in honestly: "not tested on iOS" is useful information.

Every pull request runs 15 checks: Node 18 to 24, both Redux Toolkit majors, Chrome and Firefox storage, the examples, and the native module on iOS and Android. A maintainer reviews it once the checks pass.

## Decisions (ADRs)

A new design decision, or a change to an existing one, needs an Architecture Decision Record: copy [docs/adr/0000-template.md](docs/adr/0000-template.md) to the next number, set the status to *Proposed*, and include it in your pull request. Accepted ADRs are never edited, except to mark them superseded.

## Releases

Only maintainers release, from CI, after approval. The steps are in [docs/RELEASING.md](docs/RELEASING.md).

## Conduct

Everyone taking part is expected to follow the [code of conduct](CODE_OF_CONDUCT.md).

## License

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE), like the rest of the project.
