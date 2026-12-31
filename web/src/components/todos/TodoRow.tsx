import { forwardRef } from 'react'
import { Link } from 'react-router'
import { Clock, Ellipsis, FileText, Pencil, Repeat, Trash2 } from 'lucide-react'
import { todoName } from '@/api/todos'
import type { Todo } from '@/api/types'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ttd } from '@/i18n/todos'
import { repeatText } from '@/lib/repeatText'
import { clockOf, nearText, quickPicks, whenText } from '@/lib/todoTime'
import { spaceUrls } from '@/lib/urls'
import { ROW_FACE, ROW_SECOND } from '@/lib/listRow'
import { Checkbox } from '@/components/ui/checkbox'

export interface RowActions {
  toggle: (todo: Todo) => void
  // The to-do itself, to change it.
  edit: (todo: Todo) => void
  // Its time alone. Absent where no time can be set.
  time?: (todo: Todo) => void
  // Another time for one that is overdue.
  putOff: (todo: Todo, at: number) => void
  remove: (todo: Todo) => void
  busy: boolean
}

// What a row says about a to-do that cannot be opened: the reason, in place of a page.
const reason = (t: Todo) => (t.access === 'lost' ? ttd.row.lost : t.access === 'gone' ? ttd.row.gone : '')

const TIME =
  '-mx-1 inline-flex min-w-0 items-center gap-1 rounded-md px-1 text-left tabular-nums underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 touch-hit'

// One to-do: a checkbox, the text (it opens the to-do), the time, the space (it opens the page) and a menu. One that is lost
// or whose page was deleted is muted and says why; a lost one can only be deleted. The text takes two lines at most; the box
// and the menu stand on its first. The time and the space are at the right where there is room, else under the text.
export const TodoRow = forwardRef<HTMLLIElement, { todo: Todo; now: number; actions: RowActions }>(function TodoRow(
  { todo, now, actions },
  ref,
) {
  const name = todoName(todo)
  const lost = todo.access === 'lost'
  const muted = todo.access !== 'ok'
  const done = todo.done !== null
  const because = reason(todo)
  const label = name || because || ttd.row.untitled
  const href = todo.access === 'ok' && todo.space && todo.page ? spaceUrls(todo.space.id).page(todo.page) : ''
  const at = todo.remindAt ? Date.parse(todo.remindAt) : null
  const overdue = at !== null && !done && !lost && at < now
  const time = lost || done ? undefined : actions.time
  const adds = at === null && !!time
  const about = at !== null || (todo.space && todo.access === 'ok') || todo.late || (because && name)
  const text = `line-clamp-2 [overflow-wrap:anywhere] transition-colors delay-150 duration-fast motion-reduce:transition-none ${done || muted ? 'text-muted-foreground' : ''} ${done ? 'line-through' : ''}`
  const when = at !== null && (
    <>
      {todo.repeat ? (
        <Repeat className="size-3 shrink-0" aria-hidden="true" />
      ) : (
        <Clock className="size-3 shrink-0" aria-hidden="true" />
      )}
      {overdue && <span className="sr-only">{ttd.row.overdue}</span>}
      <time dateTime={todo.remindAt!} className="truncate">
        {nearText(at, now)}
      </time>
    </>
  )
  const whole =
    at === null ? '' : [whenText(at, now), todo.repeat && repeatText(todo.repeat)].filter(Boolean).join(' · ')
  return (
    <li
      ref={ref}
      data-todo={todo.id}
      data-access={todo.access}
      data-done={done ? 'true' : 'false'}
      data-overdue={overdue || undefined}
      className={`group/todo flex min-w-0 items-start gap-1 pr-0 pl-0.5 ${ROW_FACE}`}
    >
      {/* As tall as the first line of the title with its padding: 36 px, 44 on a touch screen. */}
      <label className="flex size-9 shrink-0 cursor-pointer items-center justify-center touch-hit">
        <Checkbox
          checked={done}
          disabled={actions.busy || lost}
          aria-label={done ? ttd.row.markOpen(label) : ttd.row.markDone(label)}
          onChange={() => actions.toggle(todo)}
        />
      </label>
      <div className="flex min-w-0 flex-1 flex-col @md:flex-row @md:gap-x-3">
        {/* The button is the whole height of the line, so it is as easy to hit as the row is tall. */}
        <div className="min-w-0 flex-1 text-sm/5 pointer-coarse:text-[0.9375rem]/5">
          {lost ? (
            <span className="block py-2 pointer-coarse:py-3">
              <span className={text}>{label}</span>
            </span>
          ) : (
            <button
              type="button"
              data-slot="todo-open"
              data-touch-free=""
              aria-label={ttd.row.editOf(label)}
              onClick={() => actions.edit(todo)}
              className="block w-full rounded-md py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:py-3"
            >
              <span className={text}>{label}</span>
            </button>
          )}
        </div>
        {(about || adds) && (
          <div
            data-slot="todo-about"
            className={`${ROW_SECOND} flex items-center gap-x-2 @md:h-9 @md:max-w-[50%] @md:shrink-0 @md:pointer-coarse:h-11 ${about ? '-mt-1.5 pb-2 @md:mt-0 @md:pb-0 pointer-coarse:-mt-2.5 pointer-coarse:pb-3 @md:pointer-coarse:mt-0 @md:pointer-coarse:pb-0' : 'max-@md:hidden'}`}
          >
            {because && name && <span className="truncate">{because}</span>}
            {/* Seen with the pointer or the focus on the row; on a touch screen the menu has it. */}
            {adds && (
              <button
                type="button"
                data-slot="todo-add-time"
                onClick={() => time(todo)}
                className={`${TIME} shrink-0 opacity-0 transition-opacity duration-fast group-focus-within/todo:opacity-100 group-hover/todo:opacity-100 hover:text-foreground motion-reduce:transition-none pointer-coarse:hidden`}
              >
                <Clock className="size-3 shrink-0" aria-hidden="true" />
                {ttd.row.addTime}
              </button>
            )}
            {at !== null &&
              (time ? (
                <button
                  type="button"
                  data-slot="todo-time"
                  title={whole}
                  onClick={() => time(todo)}
                  className={`${TIME} ${overdue ? 'text-destructive' : 'hover:text-foreground'}`}
                >
                  {when}
                </button>
              ) : (
                <span
                  title={whole}
                  className={`inline-flex min-w-0 items-center gap-1 tabular-nums ${overdue ? 'text-destructive' : ''}`}
                >
                  {when}
                </span>
              ))}
            {todo.space &&
              todo.access === 'ok' &&
              (href ? (
                <Link
                  to={href}
                  title={ttd.row.open}
                  data-slot="todo-space"
                  className="-mx-1 inline-flex min-w-0 items-center gap-1 rounded-md px-1 underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 touch-hit"
                >
                  <FileText className="size-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{todo.space.name}</span>
                </Link>
              ) : (
                <span data-slot="todo-space" className="min-w-0 truncate">
                  {todo.space.name}
                </span>
              ))}
            {todo.late && <span className="shrink-0">{ttd.row.late}</span>}
          </div>
        )}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-lg"
              className="shrink-0 text-muted-foreground opacity-0 transition-opacity duration-fast group-focus-within/todo:opacity-100 group-hover/todo:opacity-100 aria-expanded:opacity-100 motion-reduce:transition-none pointer-coarse:my-1 pointer-coarse:opacity-100"
            />
          }
          aria-label={ttd.row.more(label)}
        >
          <Ellipsis aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48">
          {!lost && (
            <DropdownMenuItem data-do="edit" onClick={() => actions.edit(todo)}>
              <Pencil aria-hidden="true" />
              {ttd.row.edit}
            </DropdownMenuItem>
          )}
          {time && (
            <DropdownMenuItem data-do="time" onClick={() => time(todo)}>
              <Clock aria-hidden="true" />
              {at === null ? ttd.row.setTime : ttd.row.change}
            </DropdownMenuItem>
          )}
          {href && (
            <DropdownMenuItem data-do="open" render={<Link to={href} />}>
              <FileText aria-hidden="true" />
              {ttd.row.open}
            </DropdownMenuItem>
          )}
          {time && overdue && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>{ttd.row.putOff}</DropdownMenuLabel>
                {quickPicks(now).map((p) => (
                  <DropdownMenuItem key={p.kind} data-put-off={p.kind} onClick={() => actions.putOff(todo, p.at)}>
                    <span className="flex-1">
                      {p.kind === 'later'
                        ? ttd.picker.later
                        : p.kind === 'tomorrow'
                          ? ttd.picker.tomorrow
                          : ttd.picker.monday}
                    </span>
                    <span className="pl-4 text-xs text-muted-foreground tabular-nums">{clockOf(p.at)}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </>
          )}
          {!lost && <DropdownMenuSeparator />}
          <DropdownMenuItem
            data-do="remove"
            variant="destructive"
            disabled={actions.busy}
            onClick={() => actions.remove(todo)}
          >
            <Trash2 aria-hidden="true" />
            {ttd.row.remove}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  )
})
