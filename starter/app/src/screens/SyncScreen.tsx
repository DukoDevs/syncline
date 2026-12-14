// Sync: what the engine is doing, controls to try offline behaviour, the activity log, an
// on-device self-test, and sign-out.
import { useState } from 'react';
import { Alert, ScrollView, Switch, Text, View } from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { cleared } from '../activity';
import { SERVER_URL, USER } from '../config';
import { runSelfTest, type StepResult } from '../selftest';
import type { AppDispatch, RootState } from '../store';
import { createAppEngine, engine, sync } from '../sync';
import { Button, Card, Label, styles, SyncBadge, useColors } from '../ui';

function Line({ name, value }: { name: string; value: string }) {
  const c = useColors();
  return (
    <View style={[styles.row, { justifyContent: 'space-between', paddingVertical: 3 }]}>
      <Text style={{ color: c.muted }}>{name}</Text>
      <Text style={{ color: c.text, flexShrink: 1, textAlign: 'right' }} selectable>
        {value}
      </Text>
    </View>
  );
}

export function SyncScreen({ offline, setOffline }: { offline: boolean; setOffline: (offline: boolean) => void }) {
  const c = useColors();
  const dispatch = useDispatch<AppDispatch>();
  const status = useSelector(sync.selectStatus);
  const log = useSelector((s: RootState) => s.activity);
  const [steps, setSteps] = useState<StepResult[] | null>(null);
  const [testing, setTesting] = useState(false);

  const selfTest = async () => {
    setTesting(true);
    setSteps([]);
    const result = await runSelfTest({
      serverUrl: SERVER_URL,
      createEngine: createAppEngine,
      onStep: (s) => setSteps((prev) => [...(prev ?? []), s]),
    }).catch((err: Error) => ({ ok: false, steps: [{ name: 'Self-test', ok: false, ms: 0, detail: err.message }] }));
    setSteps(result.steps);
    setTesting(false);
  };

  const signOut = () =>
    Alert.alert('Sign out?', 'This deletes all data on this phone, including changes that have not synced yet. Data on the server stays.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void dispatch(sync.actions.wipe()) },
    ]);

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <Card>
        <Label>Status</Label>
        <SyncBadge />
        <View style={{ marginTop: 10 }}>
          <Line name="Last synced" value={status.lastSyncedAt ? new Date(status.lastSyncedAt).toLocaleTimeString() : 'not yet'} />
          <Line name="User" value={USER} />
          <Line name="Server" value={SERVER_URL} />
          <Line name="This device" value={engine.clientId ? `…${engine.clientId.slice(-12)}` : 'opening'} />
        </View>
      </Card>

      <Card>
        <Label>Try it</Label>
        <View style={[styles.row, { justifyContent: 'space-between', marginBottom: 12 }]}>
          <Text style={{ color: c.text, flex: 1 }}>Pretend to be offline</Text>
          <Switch
            value={offline}
            onValueChange={(value) => {
              setOffline(value);
              // Background syncing waits while the app says it is offline. Use it with your own
              // network listener, or leave it: failed requests are noticed and retried anyway.
              engine.setOnline(!value);
            }}
            accessibilityLabel="Pretend to be offline"
          />
        </View>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Button title="Sync now" disabled={offline} onPress={() => void engine.sync()} />
          </View>
          {status.paused && (
            <View style={{ flex: 1 }}>
              <Button title="Resume" kind="plain" onPress={() => engine.resume()} />
            </View>
          )}
        </View>
        <Text style={{ color: c.muted, marginTop: 10 }}>Offline, add or change things: they wait on the phone. Switch back and they sync. Close the app in between: nothing is lost.</Text>
      </Card>

      <Card>
        <Label>Self-test</Label>
        <Text style={{ color: c.muted, marginBottom: 10 }}>Checks this phone against the server: offline writes, a restart, merging, a refused write, a conflict and a delete. It uses its own data and a new user, so your tasks and notes are not touched.</Text>
        <Button title={testing ? 'Running…' : 'Run self-test'} disabled={testing} onPress={() => void selfTest()} />
        {steps?.map((s) => (
          <View key={s.name} style={{ marginTop: 8 }}>
            <Text style={{ color: s.ok ? c.ok : c.danger, fontWeight: '600' }}>
              {s.ok ? '✓' : '✗'} {s.name} <Text style={{ color: c.muted, fontWeight: '400' }}>({s.ms} ms)</Text>
            </Text>
            {s.detail ? <Text style={{ color: c.muted }}>{s.detail}</Text> : null}
          </View>
        ))}
        {steps && !testing && steps.length > 0 && (
          <Text style={{ marginTop: 10, fontWeight: '700', color: steps.length === 10 && steps.every((s) => s.ok) ? c.ok : c.danger }}>
            {steps.length === 10 && steps.every((s) => s.ok) ? 'All checks passed' : 'A check failed'}
          </Text>
        )}
      </Card>

      <Card>
        <View style={[styles.row, { justifyContent: 'space-between' }]}>
          <Label>Activity</Label>
          {log.length > 0 && (
            <Text style={{ color: c.accent }} onPress={() => dispatch(cleared())}>
              Clear
            </Text>
          )}
        </View>
        {log.length === 0 ? (
          <Text style={{ color: c.muted }}>Refused writes and conflicts show up here.</Text>
        ) : (
          log.map((e) => (
            <Text key={`${e.at}-${e.text}`} style={{ color: e.kind === 'info' ? c.muted : e.kind === 'conflict' ? c.warn : c.danger, marginBottom: 4 }}>
              {new Date(e.at).toLocaleTimeString()} {e.text}
            </Text>
          ))
        )}
      </Card>

      <Button title="Sign out and delete local data" kind="danger" onPress={signOut} />
    </ScrollView>
  );
}
