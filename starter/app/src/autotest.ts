// Runs the self-test once at launch and reports the result to the server's /dev/report, so a
// script can test the app on a simulator or emulator without tapping anything. Only loaded when
// the app is bundled with EXPO_PUBLIC_SELFTEST=1 (see index.ts).
import { Platform } from 'react-native';
import { SERVER_URL } from './config';
import { runSelfTest } from './selftest';
import { createAppEngine } from './sync';

void (async () => {
  const result = await runSelfTest({
    serverUrl: SERVER_URL,
    createEngine: createAppEngine,
    onStep: (s) => console.log(`[selftest] ${s.ok ? 'ok' : 'FAILED'} ${s.name}${s.detail ? `: ${s.detail}` : ''}`),
  }).catch((err: Error) => ({ ok: false, steps: [{ name: 'Self-test', ok: false, ms: 0, detail: err.message }] }));
  await fetch(`${SERVER_URL}/dev/report`, {
    method: 'POST',
    headers: { authorization: 'Bearer selftest', 'content-type': 'application/json' },
    body: JSON.stringify({ platform: `${Platform.OS} ${Platform.Version}`, ...result }),
  }).catch((err: Error) => console.warn('[selftest] could not report:', err.message));
})();
