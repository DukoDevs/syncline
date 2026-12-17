import { atom } from 'jotai';
import { sync, type Todo } from './sync';

export const added = (title: string) => sync.actions.put('todos', { title, done: false });
export const toggled = (todo: Todo) => sync.actions.patch('todos', todo.id, { done: !todo.done });
export const removed = (id: string) => sync.actions.remove('todos', id);

// Your own atoms can build on the synced ones.
export const todosAtom = sync.collection('todos');
export const openCountAtom = atom((get) => get(todosAtom).filter((todo) => !todo.done).length);
