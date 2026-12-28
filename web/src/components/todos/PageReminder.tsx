import { forwardRef, useEffect, useRef, useState } from 'react'
import { Bell } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useSpaceId, useTypes } from '@/api/hooks'
import { usePageTodo, usePageTodoDelete, usePageTodoPut } from '@/api/todos'
import type { PageMeta } from '@/api/types'
import { useOrgPlace, usePresence } from '@/lib/known'
import { Button } from '@/components/ui/button'
import { ttd } from '@/i18n/todos'
import { onButton } from '@/i18n/menuWords'
import { whenText } from '@/lib/todoTime'
import { ReminderPicker, type ReminderChoice } from './ReminderPicker'
import { RemindersNotice } from './RemindersNotice'
import { useTodosAvailable } from './useTodosAvailable'
import { Reveal } from '@/components/ui/motion'

// The bell of a page's top bar: "Remind me". Where the bar has folded it away, the page's menu has the same action.
export const ReminderBell = forwardRef<HTMLButtonElement, { onOpen: () => void; className?: string }>(
  function ReminderBell({ onOpen, className }, ref) {
    return (
      <Button
        ref={ref}
        variant="ghost"
        size="icon-sm"
        className={className}
        aria-label={onButton(ttd.page.action)}
        title={onButton(ttd.page.action)}
        onClick={onOpen}
        data-slot="reminder-bell"
      >
        <Bell />
      </Button>
    )
  },
)

// The date fields of the page's type, with the values the page has now.
function useDateFields(typeName: string, values: PageMeta) {
  const types = useTypes()
  const type = types.data?.types.find((x) => x.name === typeName)
  return (type?.fields ?? [])
    .filter((f) => f.kind === 'date')
    .map((f) => ({ title: f.title || f.key, value: values[f.key] }))
}

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : ttd.picker.failed)

// The reminder of a page: the line under its properties (what is set, who sees it, Change and Remove) and the picker that
// sets it. The picker's state is the page's own (its bar and its menu open it); it is not a property of the page.
export function PageReminder({
  page,
  typeName,
  values,
  open,
  onOpenChange,
  anchor,
}: {
  page: string
  typeName: string
  values: PageMeta
  open: boolean
  onOpenChange: (open: boolean) => void
  anchor: () => HTMLElement | null
}) {
  const available = useTodosAvailable()
  const space = useSpaceId()
  const read = usePageTodo(space, page, available)
  const put = usePageTodoPut(space, page, typeof values.title === 'string' ? values.title : '')
  const remove = usePageTodoDelete(space, page)
  const dates = useDateFields(typeName, values)
  const [error, setError] = useState('')
  const email = usePresence('todos.email', read.data?.todo?.emailAllowed ?? read.data?.emailAllowed, useOrgPlace())
  const shown = useRef(open)
  useEffect(() => {
    shown.current = open
  }, [open])
  if (!available) return null
  const todo = read.data?.todo ?? null
  const when = todo?.remindAt ? whenText(Date.parse(todo.remindAt)) : ''
  const line = !todo
    ? ''
    : todo.remindAt === null
      ? ttd.page.lineNoTime
      : todo.done
        ? ttd.page.lineDone(when)
        : ttd.page.line(when)

  const submit = (choice: ReminderChoice) => {
    setError('')
    put.mutate(choice, {
      onSuccess: () => {
        onOpenChange(false)
        toast.success(ttd.picker.saved, { duration: 1500 })
      },
      // (The picker may have been closed meanwhile.)
      onError: (e) => (shown.current ? setError(messageOf(e)) : toast.error(messageOf(e))),
    })
  }
  const clear = () =>
    remove.mutate(undefined, {
      onSuccess: () => toast.success(ttd.page.removed, { duration: 1500 }),
      onError: () => toast.error(ttd.page.failed),
    })

  return (
    <>
      <Reveal open={todo?.access === 'ok'}>
        {todo?.access === 'ok' && (
          <div
            data-slot="page-reminder"
            className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-muted/20 px-3 py-1.5 text-sm"
          >
            <Bell className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1 basis-48 text-muted-foreground">{line}</span>
            <span className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => onOpenChange(true)}
                className="rounded px-1 text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 touch-hit"
              >
                {ttd.page.change}
              </button>
              <button
                type="button"
                disabled={remove.isPending}
                onClick={clear}
                className="rounded px-1 text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50 touch-hit"
              >
                {ttd.page.remove}
              </button>
            </span>
          </div>
        )}
      </Reveal>
      {todo?.access === 'ok' && todo.remindAt && !todo.done && <RemindersNotice />}
      <ReminderPicker
        open={open}
        onOpenChange={(o) => {
          if (!o) setError('')
          onOpenChange(o)
        }}
        anchor={anchor}
        dates={dates}
        current={todo ? { remindAt: todo.remindAt, email: todo.email } : null}
        emailAllowed={email}
        emailOffBy={todo ? todo.emailOffBy : read.data?.emailOffBy}
        busy={put.isPending}
        error={error}
        onSubmit={submit}
      />
    </>
  )
}
