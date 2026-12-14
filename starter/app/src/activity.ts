import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { isSyncConflict, isSyncRejected, isSyncWriteFailed } from '@dukodevs/syncline-redux';

// A log of what the server refused and what conflicted, for the Sync tab. It shows how your own
// slices can react to sync events with the binding's action matchers.
export interface Entry {
  at: number;
  kind: 'rejected' | 'conflict' | 'failed' | 'info';
  text: string;
}

const MAX = 50;

export const activity = createSlice({
  name: 'activity',
  initialState: [] as Entry[],
  reducers: {
    logged(state, action: PayloadAction<Omit<Entry, 'at'>>) {
      state.unshift({ at: Date.now(), ...action.payload });
      state.splice(MAX);
    },
    cleared: () => [],
  },
  extraReducers: (builder) => {
    builder
      .addMatcher(isSyncRejected, (state, { payload }) => {
        state.unshift({ at: Date.now(), kind: 'rejected', text: `${payload.collection}: ${payload.message} (${payload.code}). The change was undone.` });
        state.splice(MAX);
      })
      .addMatcher(isSyncConflict, (state, { payload }) => {
        state.unshift({ at: Date.now(), kind: 'conflict', text: `${payload.collection}: changed on another device at the same time` });
        state.splice(MAX);
      })
      .addMatcher(isSyncWriteFailed, (state, { payload }) => {
        state.unshift({ at: Date.now(), kind: 'failed', text: `Could not save on the device: ${payload.error?.message ?? 'unknown error'}` });
        state.splice(MAX);
      });
  },
});

export const { logged, cleared } = activity.actions;
