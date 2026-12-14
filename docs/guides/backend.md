# Backend guide

The client syncs with any server that implements two endpoints, `POST /push` and `POST /pull`, as described in [the protocol](../../spec/PROTOCOL.md). There are two ways to get one.

## Option 1: the reference server

`@dukodevs/syncline-server` implements the protocol on Node's built-ins, with no dependencies. You give it your sign-in check and your rules; it handles conflicts, versions, deletes and paging.

```js
import { createHttpHandler, createSyncServer, sqliteStore } from '@dukodevs/syncline-server';

const sync = createSyncServer({
  collections: {
    todos: {},                          // field-level last-writer-wins
    invoices: { conflict: 'manual' },   // the app resolves conflicts
  },
  store: sqliteStore(db),               // node:sqlite or a driver with the same shape
  partitions: {
    of: (ctx, op) => ctx.teamId,        // where a new record lives
    readable: (ctx) => ctx.teamIds,     // what this user may read
  },
  authorize: async (ctx, op, current) => ctx.role !== 'viewer',
  validate: (op) => (op.fields?.title?.length > 200 ? 'title too long' : null),
});
```

### Sign-in

`authenticate` receives the request and returns the user's context, or `null` for 401. Use what your app already uses:

```js
authenticate: async (req) => {
  const token = req.headers.authorization?.replace(/^Bearer /, '');
  const user = token && (await verifySession(token)); // your code
  return user ? { userId: user.id, teamIds: user.teams, role: user.role } : null;
},
```

On 401 or 403 the client pauses instead of retrying. After your app has a new token, call `engine.resume()`.

### Where it runs

- Node's `http`, Express or Fastify: `createHttpHandler(sync, options)` is a `(req, res)` handler.
- Next.js, Hono, Deno, Bun, Cloudflare Workers: `createFetchHandler(sync, options)` takes a `Request` and returns a `Response`.
- Another database: implement the `ServerStore` interface. `memoryStore()` and `sqliteStore()` are the two included.

Every option is in the [server README](../../packages/server/README.md).

### Things to set up

- Run `sync.pruneTombstones()` every hour or so. Deleted records are kept 30 days by default, so that devices offline for less than that learn about the delete.
- Changing records from your backend (an admin tool, a webhook): use `sync.write([...])`, not the database directly, so devices are told.
- `onCommit` tells you what changed, for example to notify other devices to sync now.

## Option 2: your own server

Implement the two endpoints in any language. The protocol document says what each must do, and is written to be implemented without reading our code.

Then prove it: the conformance suite runs every scenario in [spec/vectors](../../spec/vectors/README.md) against your server over HTTP.

```bash
git clone https://github.com/DukoDevs/syncline && cd syncline && npm ci && npm run build
npm run conformance -- --url http://localhost:3000/sync
```

Your server needs a small control endpoint for the tests, described in the vectors README. Do not enable it in production.

## Security checklist

- Always use HTTPS in production.
- Check every request in `authenticate`. The client's `clientId` is not proof of anything.
- Without `partitions`, every signed-in user can read every record.
- Validate on the server. Client-side `validate` only saves a round trip.
