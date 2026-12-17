import { create } from 'zustand';
import type { SyncSlice } from '@dukodevs/syncline-zustand';
import { sync } from './sync';

interface AppState extends SyncSlice {
  title: string;
  setTitle(title: string): void;
}

export const useAppStore = create<AppState>()((set) => ({
  ...sync.slice, // the synced todos, under `syncline`
  title: '',
  setTitle: (title) => set({ title }),
}));

void sync.start(useAppStore);
