// How tabs with the same database reach each other. Sync is correct without any of this: the
// engine checks shared state inside its transactions. Messages make other tabs show a change at
// once, and the lock keeps them from all sending the same requests.

import type { StoragePeers } from '@dukodevs/syncline';
import { platform } from './platform.js';

export function tabPeers(name: string): StoragePeers {
  const id = `syncline:${name}`;
  let send: ((message: unknown) => void) | null = null;

  return {
    post(message) {
      send?.(message);
    },

    listen(listener) {
      const { BroadcastChannel: Channel, localStorage, addEventListener, removeEventListener } = platform;
      if (Channel) {
        const channel = new Channel(id);
        channel.onmessage = (event) => listener(event.data);
        send = (message) => channel.postMessage(message);
        return () => {
          send = null;
          channel.close();
        };
      }
      // Safari before 15.4: a change to localStorage raises an event in the other tabs.
      if (!localStorage || !addEventListener || !removeEventListener) return () => {};
      const onStorage = (event: { key: string | null; newValue: string | null }) => {
        if (event.key === id && event.newValue) listener((JSON.parse(event.newValue) as { message: unknown }).message);
      };
      addEventListener.call(platform, 'storage', onStorage);
      let count = 0;
      send = (message) => {
        try {
          localStorage.setItem(id, JSON.stringify({ message, n: `${Date.now()}.${count++}` })); // always a new value
          localStorage.removeItem(id);
        } catch {
          // Full or forbidden. The other tabs see the change the next time they read.
        }
      };
      return () => {
        send = null;
        removeEventListener.call(platform, 'storage', onStorage);
      };
    },

    exclusive(fn) {
      const locks = platform.navigator?.locks; // not in Safari before 15.4, nor on plain http
      return locks ? locks.request(id, fn) : fn();
    },
  };
}
