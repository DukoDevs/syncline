// Small shared pieces: colours for light and dark mode, buttons, cards and the sync badge.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useColorScheme, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSelector } from 'react-redux';
import { sync } from './sync';

const light = { bg: '#f5f6f8', card: '#ffffff', text: '#1f2328', muted: '#59636e', line: '#d8dee4', accent: '#1f5fd6', danger: '#c62828', ok: '#1a7f37', warn: '#9a6700' };
const dark: typeof light = { bg: '#0d1117', card: '#161b22', text: '#e6edf3', muted: '#9198a1', line: '#30363d', accent: '#6ea8fe', danger: '#ff7b72', ok: '#3fb950', warn: '#d29922' };
export type Colors = typeof light;

export function useColors(): Colors {
  return useColorScheme() === 'dark' ? dark : light;
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  return <View style={[styles.card, { backgroundColor: c.card, borderColor: c.line }, style]}>{children}</View>;
}

export function Button({ title, onPress, kind = 'primary', disabled }: { title: string; onPress: () => void; kind?: 'primary' | 'plain' | 'danger'; disabled?: boolean }) {
  const c = useColors();
  const color = kind === 'danger' ? c.danger : c.accent;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        kind === 'primary' ? { backgroundColor: color } : { borderColor: color, borderWidth: 1 },
        (pressed || disabled) && { opacity: disabled ? 0.4 : 0.7 },
      ]}
    >
      <Text style={[styles.buttonText, { color: kind === 'primary' ? '#fff' : color }]}>{title}</Text>
    </Pressable>
  );
}

export function Label({ children }: { children: ReactNode }) {
  const c = useColors();
  return <Text style={[styles.label, { color: c.muted }]}>{children}</Text>;
}

/** "Online, all synced" / "Offline, 2 to sync", from the store. */
export function SyncBadge() {
  const c = useColors();
  const { online, pending, syncing, paused, error } = useSelector(sync.selectStatus);
  let text = online ? 'Online' : 'Offline';
  let color = online ? c.ok : c.warn;
  if (paused) {
    text = paused === 'auth' ? 'Signed out' : paused === 'upgrade' ? 'Update the app' : 'Sync paused';
    color = c.danger;
  }
  const detail = syncing ? 'syncing…' : pending ? `${pending} to sync` : error ? `error: ${error}` : 'all synced';
  return (
    <View style={styles.badge} accessibilityLabel={`${text}, ${detail}`}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={{ color: c.text, fontWeight: '600' }}>{text}</Text>
      <Text style={{ color: c.muted }}>· {detail}</Text>
    </View>
  );
}

export const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 14, marginBottom: 12 },
  button: { borderRadius: 8, paddingVertical: 10, paddingHorizontal: 14, alignItems: 'center' },
  buttonText: { fontWeight: '600', fontSize: 15 },
  label: { fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
