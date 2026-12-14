// Notes: a note's text is not merged. When two devices edit the same note at the same time, the
// server keeps the first edit and sends the second back as a conflict (policy `manual` in
// server.mjs). This screen shows both versions and lets the user choose.
import { useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import type { ConflictRow } from '@dukodevs/syncline';
import { useDispatch, useSelector } from 'react-redux';
import type { AppDispatch } from '../store';
import { sync, type Note } from '../sync';
import { Button, Card, Label, styles, useColors } from '../ui';

const { selectAll: selectNotes } = sync.selectors('notes');

function ConflictCard({ conflict }: { conflict: ConflictRow }) {
  const c = useColors();
  const dispatch = useDispatch<AppDispatch>();
  const mine = conflict.op.kind === 'delete' ? '(you deleted it)' : String(conflict.op.fields?.body ?? '');
  const theirs = conflict.server.deleted ? '(deleted on the other device)' : String(conflict.server.fields?.body ?? '');

  const keepMine = async () => {
    const { recordId } = conflict;
    if (conflict.op.kind === 'delete') await dispatch(sync.actions.remove('notes', recordId));
    else if (conflict.server.deleted) await dispatch(sync.actions.put('notes', { id: recordId, title: '', body: '', ...conflict.op.fields, updatedAt: Date.now() } as Note));
    else await dispatch(sync.actions.patch('notes', recordId, { ...conflict.op.fields, updatedAt: Date.now() }));
    await dispatch(sync.actions.dismissConflict(conflict.id));
  };

  return (
    <Card style={{ borderColor: c.warn, borderWidth: 1 }}>
      <Text style={{ color: c.text, fontWeight: '600', marginBottom: 8 }}>This note was changed on another device at the same time. Which version do you want?</Text>
      <Label>Yours (not saved)</Label>
      <Text style={{ color: c.text, marginBottom: 8 }}>{mine}</Text>
      <Label>The other device's (shown now)</Label>
      <Text style={{ color: c.text, marginBottom: 12 }}>{theirs}</Text>
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Button title="Keep mine" onPress={() => void keepMine()} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="Keep theirs" kind="plain" onPress={() => void dispatch(sync.actions.dismissConflict(conflict.id))} />
        </View>
      </View>
    </Card>
  );
}

function Editor({ note, onClose }: { note: Note | null; onClose: () => void }) {
  const c = useColors();
  const dispatch = useDispatch<AppDispatch>();
  const [title, setTitle] = useState(note?.title ?? '');
  const [body, setBody] = useState(note?.body ?? '');

  const save = () => {
    const fields = { title: title.trim() || 'Untitled', body, updatedAt: Date.now() };
    if (note) void dispatch(sync.actions.patch('notes', note.id, fields));
    else void dispatch(sync.actions.put('notes', fields));
    onClose();
  };

  return (
    <Card>
      <TextInput placeholder="Title" placeholderTextColor={c.muted} value={title} onChangeText={setTitle} style={[styles.input, { color: c.text, borderColor: c.line, marginBottom: 8 }]} />
      <TextInput
        placeholder="Write something"
        placeholderTextColor={c.muted}
        value={body}
        onChangeText={setBody}
        multiline
        style={[styles.input, { color: c.text, borderColor: c.line, minHeight: 120, textAlignVertical: 'top', marginBottom: 12 }]}
      />
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Button title="Save" onPress={save} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="Cancel" kind="plain" onPress={onClose} />
        </View>
        {note && (
          <View style={{ flex: 1 }}>
            <Button
              title="Delete"
              kind="danger"
              onPress={() => {
                void dispatch(sync.actions.remove('notes', note.id));
                onClose();
              }}
            />
          </View>
        )}
      </View>
    </Card>
  );
}

export function NotesScreen() {
  const c = useColors();
  const notes = useSelector(selectNotes);
  const conflicts = useSelector(sync.selectConflicts).filter((x) => x.collection === 'notes');
  const [open, setOpen] = useState<Note | 'new' | null>(null);

  return (
    <FlatList
      data={open ? [] : notes}
      keyExtractor={(n) => n.id}
      contentContainerStyle={{ padding: 16 }}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={
        <>
          {conflicts.map((x) => (
            <ConflictCard key={x.id} conflict={x} />
          ))}
          {open ? (
            <Editor key={open === 'new' ? 'new' : open.id} note={open === 'new' ? null : open} onClose={() => setOpen(null)} />
          ) : (
            <View style={{ marginBottom: 12 }}>
              <Button title="New note" onPress={() => setOpen('new')} />
            </View>
          )}
        </>
      }
      ListEmptyComponent={open ? undefined : <Text style={{ color: c.muted, textAlign: 'center', marginTop: 24 }}>No notes yet.</Text>}
      renderItem={({ item }) => (
        <Pressable onPress={() => setOpen(item)}>
          <Card>
            <Text style={{ color: c.text, fontSize: 16, fontWeight: '600' }}>{item.title}</Text>
            <Text style={{ color: c.muted, marginTop: 4 }} numberOfLines={2}>
              {item.body || 'Empty'}
            </Text>
          </Card>
        </Pressable>
      )}
    />
  );
}
