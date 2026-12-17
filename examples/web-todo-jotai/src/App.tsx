import { useState } from 'react';
import { useAtomValue } from 'jotai';
import { engine, sync } from './sync';
import { added, openCountAtom, removed, todosAtom, toggled } from './todos';

export function App() {
  const todos = useAtomValue(todosAtom);
  const open = useAtomValue(openCountAtom);
  const ready = useAtomValue(sync.hydrated);
  const { online, pending } = useAtomValue(sync.status);
  const [title, setTitle] = useState('');
  const [offline, setOffline] = useState(false);

  if (!ready) return <p>Loading…</p>;
  return (
    <main style={{ maxWidth: 480, margin: '2rem auto', fontFamily: 'system-ui, sans-serif' }}>
      <p>
        {online ? 'Online' : 'Offline'}
        {pending ? `, ${pending} to sync` : ', all synced'}
        {' '}
        <button disabled={offline} onClick={() => void engine.sync()}>
          Sync now
        </button>
        <label style={{ float: 'right' }}>
          <input
            type="checkbox"
            checked={offline}
            onChange={(e) => {
              setOffline(e.target.checked);
              engine.setOnline(!e.target.checked);
            }}
          />{' '}
          Pretend offline
        </label>
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim()) void added(title.trim());
          setTitle('');
        }}
      >
        <input placeholder="What needs doing?" value={title} onChange={(e) => setTitle(e.target.value)} style={{ width: '100%', padding: 8, boxSizing: 'border-box' }} />
      </form>
      <ul style={{ listStyle: 'none', padding: 0 }}>
        {todos.map((todo) => (
          <li key={todo.id} style={{ display: 'flex', gap: 8, padding: '6px 0' }}>
            <input type="checkbox" checked={todo.done} onChange={() => void toggled(todo)} />
            <span style={{ flex: 1, textDecoration: todo.done ? 'line-through' : 'none' }}>{todo.title}</span>
            <button onClick={() => void removed(todo.id)}>Delete</button>
          </li>
        ))}
      </ul>
      <p>{open} open</p>
    </main>
  );
}
