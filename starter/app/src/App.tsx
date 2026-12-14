import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Provider, useSelector } from 'react-redux';
import { NotesScreen } from './screens/NotesScreen';
import { SyncScreen } from './screens/SyncScreen';
import { TasksScreen } from './screens/TasksScreen';
import { store } from './store';
import { sync } from './sync';
import { SyncBadge, useColors } from './ui';

const TABS = ['Tasks', 'Notes', 'Sync'] as const;
type Tab = (typeof TABS)[number];

function Main() {
  const c = useColors();
  const [tab, setTab] = useState<Tab>('Tasks');
  const [offline, setOffline] = useState(false);
  const ready = useSelector(sync.selectHydrated); // true once the phone's data is in the store
  const conflicts = useSelector(sync.selectConflicts).length;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }} edges={['top', 'left', 'right', 'bottom']}>
      <View style={{ paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderColor: c.line, backgroundColor: c.card }}>
        <Text style={{ color: c.text, fontSize: 20, fontWeight: '700', marginBottom: 4 }}>{tab}</Text>
        <SyncBadge />
      </View>
      <View style={{ flex: 1 }}>
        {!ready ? (
          <ActivityIndicator style={{ marginTop: 40 }} />
        ) : tab === 'Tasks' ? (
          <TasksScreen offline={offline} />
        ) : tab === 'Notes' ? (
          <NotesScreen />
        ) : (
          <SyncScreen offline={offline} setOffline={setOffline} />
        )}
      </View>
      <View style={{ flexDirection: 'row', borderTopWidth: 1, borderColor: c.line, backgroundColor: c.card }} accessibilityRole="tablist">
        {TABS.map((t) => (
          <Pressable key={t} onPress={() => setTab(t)} style={{ flex: 1, alignItems: 'center', paddingVertical: 12 }} accessibilityRole="tab" accessibilityState={{ selected: tab === t }}>
            <Text style={{ color: tab === t ? c.accent : c.muted, fontWeight: tab === t ? '700' : '500', fontSize: 15 }}>
              {t}
              {t === 'Notes' && conflicts ? ` (${conflicts})` : ''}
            </Text>
          </Pressable>
        ))}
      </View>
      <StatusBar style="auto" />
    </SafeAreaView>
  );
}

export function App() {
  return (
    <Provider store={store}>
      <SafeAreaProvider>
        <Main />
      </SafeAreaProvider>
    </Provider>
  );
}
