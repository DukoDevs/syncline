// The sync server for the examples, on the reference server and SQLite.
// NOT FOR PRODUCTION: anyone can sign in as anyone. See docs/guides/backend.md for real sign-in.
//
// Run it from the repository root: npm run build && npm run example:server
// Needs Node 22.13 or later (node:sqlite).
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { createHttpHandler, createSyncServer, sqliteStore } from '@dukodevs/syncline-server';

const port = Number(process.env.PORT ?? 8787);
const file = fileURLToPath(new URL('./sync.db', import.meta.url));

const sync = createSyncServer({
  collections: { todos: {} },
  store: sqliteStore(new DatabaseSync(file)),
  // Each user sees only their own todos.
  partitions: { of: (ctx) => ctx.userId, readable: (ctx) => [ctx.userId] },
});

const handler = createHttpHandler(sync, {
  basePath: '/sync',
  allowedOrigins: ['http://localhost:5199'], // the web example
  // Demo sign-in: the bearer token is the user name.
  authenticate: (req) => {
    const m = /^Bearer ([A-Za-z0-9_-]{1,64})$/.exec(req.headers.authorization ?? '');
    return m ? { userId: m[1] } : null;
  },
});

createServer(handler).listen(port, () => console.log(`Sync server on http://localhost:${port}/sync, data in ${file}`));
setInterval(() => sync.pruneTombstones(), 60 * 60 * 1000).unref();
