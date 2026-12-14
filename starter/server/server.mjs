// The sync server for the Syncline starter app: @dukodevs/syncline-server on SQLite.
//
//   npm install && npm start          (Node 22.13 or later)
//
// FOR DEVELOPMENT ONLY. Sign-in is a demo (the bearer token is the user name), and the /dev routes
// let the app's self-test change data on the server. Before production: real authentication in
// `authenticate`, and DEV_ROUTES=0 (or delete the routes). See the backend guide:
// https://dukodevs.github.io/syncline/docs/guides/backend.html
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { createHttpHandler, createSyncServer, sqliteStore } from '@dukodevs/syncline-server';

const port = Number(process.env.PORT ?? 8787);
const file = process.env.DB ?? fileURLToPath(new URL('./sync.db', import.meta.url));
const devRoutes = process.env.DEV_ROUTES !== '0';

const sync = createSyncServer({
  collections: {
    // Field by field, the newest write wins (the default): edit a task's title on one phone and
    // tick it on another, and both changes stay.
    tasks: {},
    // A note is one block of text, so two concurrent edits are not merged: the second one is
    // returned to its device as a conflict, and the app asks the user what to keep.
    notes: { conflict: 'manual' },
  },
  store: sqliteStore(new DatabaseSync(file)),
  // Each user reads and writes only their own records.
  partitions: { of: (ctx) => ctx.userId, readable: (ctx) => [ctx.userId] },
  // Checked on the server, whatever the app sends. A refused write is rolled back on the device.
  validate: (op) => {
    if (op.collection === 'tasks' && 'title' in op.fields) {
      const title = op.fields.title;
      if (typeof title !== 'string' || !title.trim()) return 'A task needs a title';
      if (title.length > 120) return 'A task title has at most 120 characters';
    }
    return null;
  },
});

// Demo sign-in: the bearer token is the user name. Replace it with your real authentication.
const authenticate = (req) => {
  const m = /^Bearer ([A-Za-z0-9_-]{1,64})$/.exec(req.headers.authorization ?? '');
  return m ? { userId: m[1] } : null;
};

const handler = createHttpHandler(sync, { basePath: '/sync', authenticate });

/** Development routes for the self-test, limited to the caller's own partition. */
async function dev(req, res, user) {
  const send = (status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (req.method === 'GET' && req.url === '/dev/records') {
    const mine = (await sync.records()).filter((r) => r.partition === user);
    return send(200, mine.map(({ collection, id, fields, deleted, version }) => ({ collection, id, fields, deleted, version })));
  }
  if (req.method === 'POST' && req.url === '/dev/write') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const writes = JSON.parse(body);
    if (!Array.isArray(writes) || writes.length > 100) return send(400, { error: 'expected up to 100 writes' });
    // Writes "from another device": they go through the server like an admin tool's would.
    const states = await sync.write(writes.map((w) => (w.kind === 'delete' ? w : { ...w, partition: user })));
    return send(200, states);
  }
  // The app's self-test, run at launch with EXPO_PUBLIC_SELFTEST=1, reports here; scripts read it.
  if (req.url === '/dev/report') {
    if (req.method === 'GET') return send(lastReport ? 200 : 404, lastReport ?? { error: 'no report yet' });
    let body = '';
    for await (const chunk of req) body += chunk;
    lastReport = JSON.parse(body);
    console.log(`Self-test on ${lastReport.platform}: ${lastReport.ok ? 'all passed' : 'FAILED'}`);
    for (const s of lastReport.steps ?? []) console.log(`  ${s.ok ? '✓' : '✗'} ${s.name}${s.detail ? `: ${s.detail}` : ''}`);
    return send(200, { ok: true });
  }
  return send(404, { error: 'not found' });
}
let lastReport = null;

createServer(async (req, res) => {
  try {
    if (devRoutes && req.url?.startsWith('/dev/')) {
      const ctx = authenticate(req);
      if (!ctx) return void res.writeHead(401).end();
      return await dev(req, res, ctx.userId);
    }
    await handler(req, res);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.writeHead(500).end();
  }
}).listen(port, () => {
  console.log(`Syncline starter server on http://localhost:${port}/sync (data in ${file})`);
  if (devRoutes) console.log('Development routes are on (/dev/*). Set DEV_ROUTES=0 to turn them off.');
});
setInterval(() => void sync.pruneTombstones(), 60 * 60 * 1000).unref();
