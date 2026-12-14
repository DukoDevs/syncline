// Running commands and long-lived servers from the repository scripts. No dependencies.
import { spawn, spawnSync } from 'node:child_process';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Run a command to completion, showing its output; throw if it fails. */
export function run(command, argv, cwd) {
  console.log(`$ ${command} ${argv.join(' ')}`);
  const r = spawnSync(command, argv, { cwd, stdio: 'inherit', env: { ...process.env, CI: '1' } });
  if (r.status !== 0) throw new Error(`${command} ${argv.join(' ')} failed`);
}

/** Start a long-running process and wait until `url` answers. Returns a function that stops it. */
export async function serve(command, argv, cwd, url, env = {}) {
  const child = spawn(command, argv, { cwd, stdio: 'ignore', detached: true, env: { ...process.env, ...env } });
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(url, { method: 'POST' });
      return () => process.kill(-child.pid, 'SIGKILL');
    } catch {
      await sleep(200);
    }
  }
  process.kill(-child.pid, 'SIGKILL');
  throw new Error(`${url} did not answer`);
}
