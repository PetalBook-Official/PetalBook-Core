// The queries and changes of the to-dos with reminders (docs/api.md, "To-dos"): the list, the count the sidebar shows, and
// the to-do on a page. Every change reads what it touched again from the server: the order, the revision and the
// page's title are its.

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { api, ApiError } from './client'
import { UNREAD_POLL_MS } from './hooks'
import type { Todo, TodoChange, TodoCreate, TodoPut, TodoState } from './types'
import { runInTenant } from '@/lib/currentTenant'
import { keepsTodos, keptTodos } from '@/lib/keptTodos'
import { tenantsOfSpaces } from '@/lib/lastAnswers'
import { remindersChanged } from '@/lib/reminders'
import { endOfDay, rfc3339 } from '@/lib/todoTime'

export const todoKeys = {
  all: ['todos'] as const,
  list: (state: TodoState, tenant: string) => ['todos', 'list', state, tenant] as const,
  due: ['todos', 'due'] as const,
  page: (space: string, page: string) => ['todos', 'page', space, page] as const,
}

// The list a page at a time. `enabled` is false for the done group until it is opened.
export function useTodoList(state: TodoState, tenant: string, enabled = true) {
  return useInfiniteQuery({
    queryKey: todoKeys.list(state, tenant),
    queryFn: ({ pageParam, signal }) => keptTodos.list(state, pageParam || undefined, tenant, signal),
    initialPageParam: '',
    getNextPageParam: (last) => last.next || undefined,
    enabled,
    staleTime: 10_000,
    refetchOnWindowFocus: 'always',
  })
}

// The count of overdue and due-today to-dos: those with a time before the end of the browser's day. Asked with the bell's
// poll, and only while the window is in front. The end of the day is read at each ask, so a new day is counted by itself.
export function useTodoDue(enabled: boolean) {
  return useQuery({
    queryKey: todoKeys.due,
    queryFn: ({ signal }) => {
      const before = endOfDay(Date.now())
      return keptTodos.due(before, async () => (await api.todosDue(rfc3339(before), signal)).count, signal)
    },
    enabled,
    staleTime: 30_000,
    refetchInterval: UNREAD_POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: 'always',
  })
}

// Whether what asked for a change is still on the screen, and can say that it was refused.
function useThere() {
  const there = useRef(true)
  useEffect(() => {
    there.current = true
    return () => void (there.current = false)
  }, [])
  return () => there.current
}
function useChanged() {
  const qc = useQueryClient()
  // (In an app it says so itself: lib/keptTodos.)
  // `timed`: the person has just set a time.
  return (timed = false) => {
    remindersChanged(timed)
    return keepsTodos() ? undefined : qc.invalidateQueries({ queryKey: todoKeys.all })
  }
}

export function useTodoCreate() {
  const changed = useChanged()
  const there = useThere()
  return useMutation({
    mutationFn: (input: TodoCreate) => keptTodos.create(input, there),
    onSuccess: (_done, input) => changed(!!input.remindAt),
  })
}
export function useTodoChange() {
  const changed = useChanged()
  const there = useThere()
  return useMutation({
    mutationFn: (v: { todo: Todo; change: TodoChange }) => keptTodos.change(v.todo.id, v.change, v.todo, there),
    onSuccess: (_done, v) => changed(!!v.change.remindAt),
    // What is shown is old.
    onError: (e) => void (e instanceof ApiError && e.code === 'todo_changed' && changed()),
  })
}
export function useTodoDelete() {
  const changed = useChanged()
  const there = useThere()
  return useMutation({ mutationFn: (id: string) => keptTodos.remove(id, there), onSuccess: () => changed() })
}

// What was deleted, once more: with the page it was of, or else as one of its own. A time that has passed stays as it was
// and does not fire.
export function useTodoRestore() {
  const changed = useChanged()
  return useMutation({
    mutationFn: async (t: Todo) => {
      const { remindAt, tz, email, repeat } = t
      const time = remindAt ? { remindAt, tz, passed: true as const, ...(repeat ? { repeat } : {}) } : {}
      if (t.access === 'ok' && t.space && t.page) {
        const put = () =>
          keptTodos.putPage(t.space!.id, t.page!, t.pageTitle ?? '', {
            ...(t.title ? { title: t.title } : {}),
            ...time,
            email,
            ...(t.done ? { done: true } : {}),
          })
        const tenant = tenantsOfSpaces().get(t.space.id)
        return tenant ? runInTenant(tenant, put) : put()
      }
      return keptTodos.create({ title: todoName(t), ...time, email, ...(t.done ? { done: true as const } : {}) })
    },
    onSuccess: () => changed(),
  })
}

// The caller's to-do on a page, and whether email may leave for the page's organization.
export function usePageTodo(space: string, page: string, enabled = true) {
  return useQuery({
    queryKey: todoKeys.page(space, page),
    queryFn: ({ signal }) => keptTodos.page(space, page, signal),
    enabled,
    staleTime: 10_000,
  })
}
// `title` is what the page is called, for a to-do that is made without a connection.
export function usePageTodoPut(space: string, page: string, title: string) {
  const changed = useChanged()
  const there = useThere()
  return useMutation({
    mutationFn: (input: TodoPut) => keptTodos.putPage(space, page, title, input, there),
    onSuccess: (_done, input) => changed(!!input.remindAt),
  })
}
export function usePageTodoDelete(space: string, page: string) {
  const changed = useChanged()
  const there = useThere()
  return useMutation({ mutationFn: () => keptTodos.removePage(space, page, there), onSuccess: () => changed() })
}

// The words a to-do is shown by: its own, else its page's.
export const todoName = (t: Todo): string => t.title || t.pageTitle || ''
