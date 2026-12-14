import { configureStore } from '@reduxjs/toolkit';
import { activity } from './activity';
import { engine, sync } from './sync';

export const store = configureStore({
  reducer: {
    syncline: sync.reducer, // your synced data, sync status and conflicts
    activity: activity.reducer,
  },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().prepend(sync.middleware),
});

// Opens the database, loads it into the store, then syncs in the background: after each change,
// every minute, and when the app says it is back online.
void sync.start(store);

// Problems worth knowing about while developing. Syncing retries on its own.
engine.on('error', (err) => console.warn('[syncline]', err.message));

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
