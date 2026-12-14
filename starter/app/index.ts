import { registerRootComponent } from 'expo';
import { App } from './src/App';

registerRootComponent(App);

// Bundled with EXPO_PUBLIC_SELFTEST=1, the app also runs its self-test at launch (src/autotest.ts).
if (process.env.EXPO_PUBLIC_SELFTEST === '1') void import('./src/autotest');
