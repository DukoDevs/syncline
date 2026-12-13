import { sync, type Todo } from './sync';

export const added = (title: string) => sync.actions.put('todos', { title, done: false });
export const toggled = (todo: Todo) => sync.actions.patch('todos', todo.id, { done: !todo.done });
export const removed = (id: string) => sync.actions.remove('todos', id);
export const { selectAll: selectTodos } = sync.selectors('todos');
