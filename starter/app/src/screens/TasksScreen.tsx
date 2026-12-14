// Tasks: create, tick, rename and delete. Every change is stored on the phone first and synced later.
// On the server, tasks merge field by field: rename on one phone, tick on another, and both stay.
import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, Switch, Text, TextInput, View } from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import type { AppDispatch } from '../store';
import { engine, sync, type Task } from '../sync';
import { Card, styles, useColors } from '../ui';

const { selectAll: selectTasks } = sync.selectors('tasks');

function TaskRow({ task }: { task: Task }) {
  const c = useColors();
  const dispatch = useDispatch<AppDispatch>();
  const [editing, setEditing] = useState<string | null>(null);

  const save = () => {
    const title = editing?.trim();
    if (title && title !== task.title) void dispatch(sync.actions.patch('tasks', task.id, { title }));
    setEditing(null);
  };

  return (
    <View style={[styles.row, { paddingVertical: 8, borderBottomWidth: 1, borderColor: c.line }]}>
      <Switch value={task.done} onValueChange={(done) => void dispatch(sync.actions.patch('tasks', task.id, { done }))} accessibilityLabel={`Done: ${task.title}`} />
      {editing === null ? (
        <Pressable style={{ flex: 1 }} onPress={() => setEditing(task.title)} accessibilityHint="Rename">
          <Text style={{ fontSize: 16, color: task.done ? c.muted : c.text, textDecorationLine: task.done ? 'line-through' : 'none' }}>{task.title}</Text>
        </Pressable>
      ) : (
        <TextInput autoFocus value={editing} onChangeText={setEditing} onSubmitEditing={save} onBlur={save} style={[styles.input, { flex: 1, color: c.text, borderColor: c.line, paddingVertical: 6 }]} />
      )}
      <Pressable onPress={() => void dispatch(sync.actions.remove('tasks', task.id))} hitSlop={8} accessibilityLabel={`Delete ${task.title}`}>
        <Text style={{ color: c.danger, fontSize: 15 }}>Delete</Text>
      </Pressable>
    </View>
  );
}

export function TasksScreen({ offline }: { offline: boolean }) {
  const c = useColors();
  const dispatch = useDispatch<AppDispatch>();
  const tasks = useSelector(selectTasks);
  const [title, setTitle] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const left = tasks.filter((t) => !t.done).length;

  const add = () => {
    if (!title.trim()) return;
    // Resolves once the task is stored on the phone; it is on screen before that.
    void dispatch(sync.actions.put('tasks', { title: title.trim(), done: false }));
    setTitle('');
  };

  return (
    <FlatList
      data={tasks}
      keyExtractor={(t) => t.id}
      contentContainerStyle={{ padding: 16 }}
      keyboardShouldPersistTaps="handled"
      // Pull down to sync now. Otherwise it syncs after each change and every minute.
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          enabled={!offline}
          onRefresh={() => {
            setRefreshing(true);
            void engine.sync().finally(() => setRefreshing(false));
          }}
        />
      }
      ListHeaderComponent={
        <Card>
          <TextInput
            placeholder="Add a task"
            placeholderTextColor={c.muted}
            value={title}
            onChangeText={setTitle}
            onSubmitEditing={add}
            returnKeyType="done"
            style={[styles.input, { color: c.text, borderColor: c.line }]}
          />
          <Text style={{ color: c.muted, marginTop: 8 }}>
            {tasks.length ? `${left} of ${tasks.length} left. Tap a title to rename it.` : 'Nothing yet. Tasks work offline too.'}
          </Text>
        </Card>
      }
      renderItem={({ item }) => <TaskRow task={item} />}
    />
  );
}
