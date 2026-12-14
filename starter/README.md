# Syncline starter

A ready-to-run offline-first app for iOS and Android, with its own sync server. Copy it, run it, then make it yours.

- **The app** (`app/`): Expo SDK 58, React Native 0.88, Redux Toolkit, and storage in the phone's own SQLite. Three tabs:
  - **Tasks**: add, tick, rename, delete. Edits from two phones merge field by field.
  - **Notes**: when two phones edit the same note at the same time, the app shows both versions and lets you choose.
  - **Sync**: status, a "pretend to be offline" switch, sync now, an activity log of refused writes and conflicts, sign-out, and a **self-test** that checks sync end to end on the phone.
- **The server** (`server/`): `@dukodevs/syncline-server` on SQLite, about 100 lines. Data per user, validation, and a conflict policy per collection.

Everything comes from npm: `@dukodevs/syncline`, `-redux`, `-storage-sqlite` and `-server`, with no other runtime dependencies.

## Get it

```bash
npx degit DukoDevs/syncline/starter my-app     # or: git clone --depth 1 https://github.com/DukoDevs/syncline && cp -r syncline/starter my-app
cd my-app
```

## Run it

You need Node 22.13 or later, and Xcode (iOS) or Android Studio (Android). The app has native code (the SQLite storage), so it runs as a **development build**, not in Expo Go.

```bash
# 1. The server. Leave it running.
cd server
npm install
npm start                      # http://localhost:8787/sync

# 2. The app, in another terminal.
cd app
npm install
npm run ios                    # or: npm run android
```

The first build takes several minutes. The iOS simulator reaches the server at `localhost` and the Android emulator at `10.0.2.2`; the app picks the right one.

**On a real phone**, on the same Wi-Fi as your computer, give the app your computer's address:

```bash
EXPO_PUBLIC_SERVER_URL=http://192.168.1.20:8787 npm run ios     # your computer's IP
```

**Two devices, one account:** run it on a simulator and an emulator, or two phones. Both sign in as `demo`; change it with `EXPO_PUBLIC_USER=alice`.

## Things to try

1. Add a few tasks. They appear at once and are saved on the phone before anything is sent.
2. On the **Sync** tab, turn on **Pretend to be offline**. Add, tick and delete things: the badge counts what is waiting.
3. Force-quit the app and open it again. Everything is still there, including the changes waiting to sync.
4. Turn offline off. The waiting changes sync.
5. On two devices: rename a task on one and tick it on the other. Both changes stay.
6. On two devices, both offline: edit the same note differently, then go online one after the other. The second one gets a conflict card on **Notes**: keep yours or theirs.
7. Run the **self-test**. Ten checks against the server, with their own data: all should pass.

## Test on your devices

The self-test is the quickest way to check Syncline on a phone, a simulator or an emulator:

| Check | What it proves |
|---|---|
| Opens storage on the device | The native SQLite module is linked and works |
| Reaches the server | Network, address and sign-in are right |
| Offline, a write is stored and waits | Writes never need a network |
| Survives a restart | The write and its place in the queue are on disk, not in memory |
| Back online, the write reaches the server | The queue is sent |
| Another device's change arrives | Pulling works |
| Concurrent edits to different fields both stay | Field-level merging |
| An invalid write is refused and rolled back | Server validation, and the app's undo |
| Concurrent edits to a note become a conflict | The `manual` conflict policy |
| A delete reaches the server | Deletes sync too |

The same checks run in Node, without a phone:

```bash
cd app && npm run selftest            # against http://localhost:8787
```

Or on a simulator or emulator with no tapping, as CI does after every native build. Bundled with `EXPO_PUBLIC_SELFTEST=1`, the app runs the self-test at launch and reports to the server. From a clone of the repository, with the app built and installed (`npx expo run:ios --no-bundler` or `run:android`):

```bash
npm run test:starter -- ios           # or android; starts the server and Metro itself
```

For the parts a script cannot do, also try steps 2 to 4 above with a real force-quit, and turn on airplane mode instead of the switch.

## Make it yours

| To | Change |
|---|---|
| Add a collection | Its type and name in `app/src/sync.ts`, and in `collections` in `server/server.mjs`. |
| Choose how conflicts resolve | `conflict` per collection in `server/server.mjs`: `lww-field` (default), `server-wins`, `client-wins`, `manual`, or your own function. See the [conflicts guide](https://dukodevs.github.io/syncline/docs/guides/conflicts.html). |
| Validate data | `validate` in `server/server.mjs`. A refused write is undone on the phone, and the app gets a `rejected` action. |
| Use real sign-in | Replace `authenticate` in `server/server.mjs` with your token check, and `getHeaders` in `app/src/sync.ts` with your token. |
| Change the shape of your data | Raise `schemaVersion`. See the [migrations guide](https://dukodevs.github.io/syncline/docs/guides/migrations.html). |
| Use your own backend | Implement the [protocol](https://dukodevs.github.io/syncline/spec/PROTOCOL.html), then check it with the conformance suite. See the [backend guide](https://dukodevs.github.io/syncline/docs/guides/backend.html). |

**Before production:** real sign-in, HTTPS, and the development routes turned off (`DEV_ROUTES=0`, or delete them from `server.mjs`: they let the self-test write to the server). Remove the self-test screen from the app, or keep it behind a debug flag.

## Files

```
app/
  src/sync.ts           the engine, your collections, and the Redux binding
  src/store.ts          the Redux store
  src/activity.ts       a slice that reacts to sync events (refused writes, conflicts)
  src/screens/          Tasks, Notes (with conflict resolution), Sync
  src/selftest.ts       the end-to-end checks, shared with scripts/selftest.ts
  src/autotest.ts       runs them at launch when EXPO_PUBLIC_SELFTEST=1
  src/config.ts         server address and user
server/
  server.mjs            the sync server
```

More: [documentation](https://dukodevs.github.io/syncline/) · [GitHub](https://github.com/DukoDevs/syncline)
