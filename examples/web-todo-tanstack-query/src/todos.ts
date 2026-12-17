import { useMutation, useQuery } from '@tanstack/react-query';
import { sync, type Todo } from './sync';

export const useTodos = () => useQuery(sync.list('todos'));
export const useStatus = () => useQuery(sync.status());

export function useTodoActions() {
  const put = useMutation(sync.mutations.put('todos'));
  const patch = useMutation(sync.mutations.patch('todos'));
  const remove = useMutation(sync.mutations.remove('todos'));
  return {
    added: (title: string) => put.mutateAsync({ title, done: false }),
    toggled: (todo: Todo) => patch.mutateAsync({ id: todo.id, fields: { done: !todo.done } }),
    removed: (id: string) => remove.mutateAsync(id),
  };
}
