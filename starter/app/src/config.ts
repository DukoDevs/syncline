import { Platform } from 'react-native';

// Where the starter server runs. The iOS simulator reaches this computer at localhost and the
// Android emulator at 10.0.2.2. On a phone, use the computer's address on your Wi-Fi:
//   EXPO_PUBLIC_SERVER_URL=http://192.168.1.20:8787 npm run ios
export const SERVER_URL = process.env.EXPO_PUBLIC_SERVER_URL ?? `http://${Platform.OS === 'android' ? '10.0.2.2' : 'localhost'}:8787`;

// Demo sign-in: the server accepts any user name as the token. Two devices with the same name
// share their data. Replace with your real sign-in (see README, "Make it yours").
export const USER = process.env.EXPO_PUBLIC_USER ?? 'demo';
