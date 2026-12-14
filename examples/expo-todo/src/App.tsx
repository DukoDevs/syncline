import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Provider, useDispatch, useSelector } from 'react-redux';
import { type AppDispatch, store } from './store';
import { engine, sync } from './sync';
import { added, removed, selectTodos, toggled } from './todos';

function Todos() {
  const dispatch = useDispatch<AppDispatch>();
  const todos = useSelector(selectTodos);
  const ready = useSelector(sync.selectHydrated);
  const { online, pending } = useSelector(sync.selectStatus);
  const [title, setTitle] = useState('');
  const [offline, setOffline] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  if (!ready) return <Text style={styles.note}>Loading…</Text>;
  return (
    <>
      <View style={styles.row}>
        <Text style={styles.note}>
          {online ? 'Online' : 'Offline'}
          {pending ? `, ${pending} to sync` : ', all synced'}
        </Text>
        <Text>Pretend offline</Text>
        <Switch
          value={offline}
          onValueChange={(value) => {
            setOffline(value);
            engine.setOnline(!value);
          }}
        />
      </View>
      <TextInput
        style={styles.input}
        placeholder="What needs doing?"
        value={title}
        onChangeText={setTitle}
        onSubmitEditing={() => {
          if (title.trim()) dispatch(added(title.trim()));
          setTitle('');
        }}
      />
      <FlatList
        data={todos}
        keyExtractor={(todo) => todo.id}
        // Pull down to sync now; otherwise the engine syncs after each change and every minute.
        refreshing={refreshing}
        onRefresh={
          offline
            ? undefined
            : () => {
                setRefreshing(true);
                void engine.sync().finally(() => setRefreshing(false));
              }
        }
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Switch value={item.done} onValueChange={() => void dispatch(toggled(item))} />
            <Text style={[styles.title, item.done && styles.done]}>{item.title}</Text>
            <Pressable onPress={() => dispatch(removed(item.id))}>
              <Text style={styles.delete}>Delete</Text>
            </Pressable>
          </View>
        )}
      />
    </>
  );
}

export function App() {
  return (
    <Provider store={store}>
      <SafeAreaProvider>
        <SafeAreaView style={styles.screen}>
          <Todos />
          <StatusBar style="auto" />
        </SafeAreaView>
      </SafeAreaProvider>
    </Provider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 16, backgroundColor: '#fff' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  note: { flex: 1, color: '#555' },
  input: { borderWidth: 1, borderColor: '#ccc', borderRadius: 6, padding: 10, marginVertical: 8 },
  title: { flex: 1, fontSize: 16 },
  done: { textDecorationLine: 'line-through', color: '#999' },
  delete: { color: '#c00' },
});
