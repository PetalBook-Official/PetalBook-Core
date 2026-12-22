import { forwardRef } from 'react'
import { Link } from 'react-router'
import { Clock, Trash2 } from 'lucide-react'
import { todoName } from '@/api/todos'
import type { Todo } from '@/api/types'
import { Button } from '@/components/ui/button'
import { ttd } from '@/i18n/todos'
import { whenText } from '@/lib/todoTime'
import { spaceUrls } from '@/lib/urls'
import { LIST_BOX_ITEM } from '@/lib/density'

export interface RowActions {
  toggle: (todo: Todo) => void
  edit: (todo: Todo, chip: HTMLElement) => void
  remove: (todo: Todo) => void
  busy: boolean
}

// What a row says about a to-do that cannot be opened: the reason, in place of a page.
const reason = (t: Todo) => (t.access === 'lost' ? ttd.row.lost : t.access === 'gone' ? ttd.row.gone : '')

// One to-do: a checkbox, the title (it opens the page), the time and the space. A to-do with no page has a plain title;
// one that is lost or whose page was deleted is muted and says why. The time sits under the title when the row is narrow.
export const TodoRow = forwardRef<HTMLLIElement, { todo: Todo; now: number; actions: RowActions }>(function TodoRow(
  { todo, now, actions },
  ref,
) {
  const name = todoName(todo)
  const muted = todo.access !== 'ok'
  const done = todo.done !== null
  const because = reason(todo)
  const label = name || because || ttd.row.untitled
  const href = todo.access === 'ok' && todo.space && todo.page ? spaceUrls(todo.space.id).page(todo.page) : ''
  const at = todo.remindAt ? Date.parse(todo.remindAt) : null
  const text = `[overflow-wrap:anywhere] ${done || muted ? 'text-muted-foreground' : ''} ${done ? 'line-through' : ''}`
  return (
    <li
      ref={ref}
      data-todo={todo.id}
      data-access={todo.access}
      data-done={done ? 'true' : 'false'}
      className={`flex items-start gap-1 rounded-xl border bg-card py-1 pr-1 pl-1 text-card-foreground pointer-coarse:py-0 ${LIST_BOX_ITEM}`}
    >
      <label className="flex size-9 shrink-0 cursor-pointer items-center justify-center touch-hit">
        <input
          type="checkbox"
          checked={done}
          disabled={actions.busy || todo.access === 'lost'}
          aria-label={done ? ttd.row.markOpen(label) : ttd.row.markDone(label)}
          onChange={() => actions.toggle(todo)}
          className="size-4 accent-[var(--brand)] pointer-coarse:size-5"
        />
      </label>
      <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2">
        <div className="min-w-0 flex-1 basis-48 text-sm">
          {href ? (
            <Link to={href} title={ttd.row.open} className={`${text} hover:underline underline-offset-4`}>
              {label}
            </Link>
          ) : (
            <span className={text}>{label}</span>
          )}
          {because && name && <p className="text-xs text-muted-foreground">{because}</p>}
        </div>
        {/* (On a touch screen large text may be wider than the row: it wraps, the box around the list would cut it.) */}
        <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground pointer-coarse:shrink">
          {at !== null &&
            (todo.access === 'ok' && !done ? (
              <button
                type="button"
                data-slot="todo-time"
                title={ttd.row.change}
                onClick={(e) => actions.edit(todo, e.currentTarget)}
                className="inline-flex items-center gap-1 rounded-md px-1 text-left tabular-nums underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 touch-hit"
              >
                <Clock className="size-3 shrink-0" aria-hidden="true" />
                <time dateTime={todo.remindAt!}>{whenText(at, now)}</time>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Clock className="size-3 shrink-0" aria-hidden="true" />
                <time dateTime={todo.remindAt!}>{whenText(at, now)}</time>
              </span>
            ))}
          {todo.space && todo.access === 'ok' && (
            <span data-slot="todo-space" className="min-w-0 truncate">
              {todo.space.name}
            </span>
          )}
          {todo.late && <span>{ttd.row.late}</span>}
        </div>
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="my-0.5 size-8 shrink-0"
        aria-label={`${ttd.row.remove}: ${label}`}
        title={ttd.row.remove}
        disabled={actions.busy}
        onClick={() => actions.remove(todo)}
      >
        <Trash2 aria-hidden="true" />
      </Button>
    </li>
  )
})
