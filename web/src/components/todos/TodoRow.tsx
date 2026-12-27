import { forwardRef } from 'react'
import { Link } from 'react-router'
import { Clock, Trash2 } from 'lucide-react'
import { todoName } from '@/api/todos'
import type { Todo } from '@/api/types'
import { Button } from '@/components/ui/button'
import { ttd } from '@/i18n/todos'
import { whenText } from '@/lib/todoTime'
import { spaceUrls } from '@/lib/urls'
import { ROW_FACE, ROW_SECOND } from '@/lib/listRow'
import { Checkbox } from '@/components/ui/checkbox'

export interface RowActions {
  toggle: (todo: Todo) => void
  // Absent where no time can be set.
  edit?: (todo: Todo, chip: HTMLElement) => void
  remove: (todo: Todo) => void
  busy: boolean
  // The to-do being removed.
  removing: string
}

// What a row says about a to-do that cannot be opened: the reason, in place of a page.
const reason = (t: Todo) => (t.access === 'lost' ? ttd.row.lost : t.access === 'gone' ? ttd.row.gone : '')

// One to-do: a checkbox, the title (it opens the page), the time and the space. A to-do with no page has a plain title;
// one that is lost or whose page was deleted is muted and says why. The title takes two lines at most; the box and the
// button at the end stand on its first. The time and the space are at the right where there is room, else under the title.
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
  const about = at !== null || (todo.space && todo.access === 'ok') || todo.late || (because && name)
  const text = `line-clamp-2 [overflow-wrap:anywhere] transition-colors delay-150 duration-fast motion-reduce:transition-none ${done || muted ? 'text-muted-foreground' : ''} ${done ? 'line-through' : ''}`
  return (
    <li
      ref={ref}
      data-todo={todo.id}
      data-access={todo.access}
      data-done={done ? 'true' : 'false'}
      className={`group/todo flex min-w-0 items-start gap-1 pr-0 pl-0.5 ${ROW_FACE}`}
    >
      {/* As tall as the first line of the title with its padding: 36 px, 44 on a touch screen. */}
      <label className="flex size-9 shrink-0 cursor-pointer items-center justify-center touch-hit">
        <Checkbox
          checked={done}
          disabled={actions.busy || todo.access === 'lost'}
          aria-label={done ? ttd.row.markOpen(label) : ttd.row.markDone(label)}
          onChange={() => actions.toggle(todo)}
        />
      </label>
      <div className="flex min-w-0 flex-1 flex-col @md:flex-row @md:gap-x-3">
        {/* The link is the whole height of the line, so it is as easy to hit as the row is tall. */}
        <div className="min-w-0 flex-1 text-sm/5 pointer-coarse:text-[0.9375rem]/5">
          {href ? (
            <Link
              to={href}
              title={ttd.row.open}
              data-touch-free=""
              className="block py-2 underline-offset-4 outline-none hover:underline pointer-coarse:py-3"
            >
              <span className={text}>{label}</span>
            </Link>
          ) : (
            <span className="block py-2 pointer-coarse:py-3">
              <span className={text}>{label}</span>
            </span>
          )}
        </div>
        {about && (
          <div
            data-slot="todo-about"
            className={`${ROW_SECOND} -mt-1.5 flex items-center gap-x-2 pb-2 @md:mt-0 @md:h-9 @md:max-w-[50%] @md:shrink-0 @md:pb-0 pointer-coarse:-mt-2.5 pointer-coarse:pb-3 @md:pointer-coarse:mt-0 @md:pointer-coarse:h-11 @md:pointer-coarse:pb-0`}
          >
            {because && name && <span className="truncate">{because}</span>}
            {at !== null &&
              (todo.access === 'ok' && !done && actions.edit ? (
                <button
                  type="button"
                  data-slot="todo-time"
                  title={ttd.row.change}
                  onClick={(e) => actions.edit!(todo, e.currentTarget)}
                  className="-mx-1 inline-flex min-w-0 items-center gap-1 rounded-md px-1 text-left tabular-nums underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 touch-hit"
                >
                  <Clock className="size-3 shrink-0" aria-hidden="true" />
                  <time dateTime={todo.remindAt!} className="truncate">
                    {whenText(at, now)}
                  </time>
                </button>
              ) : (
                <span className="inline-flex min-w-0 items-center gap-1 tabular-nums">
                  <Clock className="size-3 shrink-0" aria-hidden="true" />
                  <time dateTime={todo.remindAt!} className="truncate">
                    {whenText(at, now)}
                  </time>
                </span>
              ))}
            {todo.space && todo.access === 'ok' && (
              <span data-slot="todo-space" className="min-w-0 truncate">
                {todo.space.name}
              </span>
            )}
            {todo.late && <span className="shrink-0">{ttd.row.late}</span>}
          </div>
        )}
      </div>
      <Button
        variant="ghost"
        size="icon-lg"
        className="shrink-0 text-muted-foreground opacity-0 transition-opacity duration-fast group-focus-within/todo:opacity-100 group-hover/todo:opacity-100 motion-reduce:transition-none pointer-coarse:my-1 pointer-coarse:opacity-100"
        aria-label={`${ttd.row.remove}: ${label}`}
        title={ttd.row.remove}
        busy={actions.removing === todo.id && `${ttd.row.remove}: ${label}`}
        disabled={actions.busy}
        onClick={() => actions.remove(todo)}
      >
        <Trash2 aria-hidden="true" />
      </Button>
    </li>
  )
})
