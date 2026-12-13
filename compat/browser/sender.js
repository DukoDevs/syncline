// In an iframe: another window of the same site.
import { indexedDBStorage } from '@syncline/storage-indexeddb';

globalThis.BroadcastChannel = undefined;
const { peers } = indexedDBStorage({ name: 'messages' });
peers.listen(() => {});
peers.post({ n: 1 });
peers.post({ n: 1 }); // the same message again must arrive too
