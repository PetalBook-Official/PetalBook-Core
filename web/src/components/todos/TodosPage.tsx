import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { Bell, ChevronRight, CircleCheck, X } from 'lucide-react'
import { ApiError } from '@/api/client'
import { useSession } from '@/api/hooks'
import { useTodoChange, useTodoCreate, useTodoDelete, useTodoList } from '@/api/todos'
import type { Todo } from '@/api/types'
import { known, SITE_PLACE, usePresence } from '@/lib/known'
import { ErrorState } from '@/components/common'
import { PageHeading } from '@/components/layout/PageHeading'
import { BarTitle } from '@/components/layout/BarTitle'
import { PAGE_ICONS } from '@/lib/pageIcons'
import { TopBar } from '@/components/layout/TopBar'
import { NARROW_COLUMN } from '@/components/layout/frames'
import { ListSkeleton } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { ttd } from '@/i18n/todos'
import { HOME_TENANT } from '@/lib/currentTenant'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { groupTodos, whenText } from '@/lib/todoTime'
import { ReminderPicker, type ReminderChoice } from './ReminderPicker'
import { TodoRow, type RowActions } from './TodoRow'
import { RemindersNotice } from './RemindersNotice'
import { remindsHere } from '@/lib/reminders'
import { useTodosAvailable } from './useTodosAvailable'
import { ROW_LIST, ROW_LIST_OUT, ROW_ONE } from '@/lib/listRow'
import { Reveal, Rows } from '@/components/ui/motion'

const MAX_TITLE = 200

const messageOf = (e: unknown, fallback: string) =>
  e instanceof ApiError && (e.code === 'invalid' || e.code === 'todos_full') ? e.message : fallback

// The clock the groups are drawn by, read again every minute (a to-do slides from Today to Overdue at midnight).
// A moment already passed by less than this is still the moment chosen (the picker allows the same minute).
const PAST_GRACE = 60_000
const wallClock = () => Date.now()

function useNow() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

// What is being changed in the picker: a new to-do's time (the quick add), or the time of a row.
type Editing = { kind: 'new' } | { kind: 'row'; todo: Todo }

// The list of the person's to-dos (docs/api.md, "To-dos"): every organization's together, each row labeled with its space,
// in the groups Overdue, Today, Upcoming and No time by the browser's day, and the done ones in a group that is read only
// when it is opened. At the top an input makes a to-do with no page, with a button for its time.
export default function TodosPage() {
  const heading = useRef<HTMLHeadingElement>(null)
  useDocumentTitle(ttd.title)
  const session = useSession()
  const available = useTodosAvailable()
  const [params, setParams] = useSearchParams()
  const orgs = session.data?.user?.tenants ?? []
  // The filter is shown only when there is something to choose between. A value that is not one of the person's is none.
  const filtered = orgs.length > 1
  const asked = params.get('org') ?? ''
  const tenant = filtered && (asked === HOME_TENANT || orgs.some((o) => o.id === asked)) ? asked : ''

  const open = useTodoList('open', tenant, available)
  const [doneOpen, setDoneOpen] = useState(false)
  const done = useTodoList('done', tenant, available && doneOpen)
  const create = useTodoCreate()
  const change = useTodoChange()
  const del = useTodoDelete()
  const now = useNow()
  const reminds = remindsHere()

  const [draft, setDraft] = useState('')
  const [chosen, setChosen] = useState<ReminderChoice | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [error, setError] = useState('')
  const chip = useRef<HTMLElement | null>(null)
  const timeButton = useRef<HTMLButtonElement>(null)

  const items = useMemo(() => open.data?.pages.flatMap((p) => p.items) ?? [], [open.data])
  const doneItems = useMemo(() => done.data?.pages.flatMap((p) => p.items) ?? [], [done.data])
  const groups = useMemo(() => groupTodos(items, now), [items, now])
  // `todos.email` for a to-do with no page is the site's.
  const siteEmail = usePresence('todos.email', open.data?.pages[0]?.emailAllowed, SITE_PLACE)
  const siteOffBy = open.data?.pages[0]?.emailOffBy

  if (session.data && !available) return <NotFoundPage />

  const fail = (e: unknown) => {
    if (e instanceof ApiError && e.code === 'todo_changed') toast.error(ttd.row.changed)
    else toast.error(messageOf(e, ttd.row.failed))
  }
  const actions: RowActions = {
    busy: change.isPending || del.isPending,
    removing: del.isPending ? del.variables : '',
    toggle: (t) => change.mutate({ todo: t, change: { done: t.done === null } }, { onError: fail }),
    edit: reminds
      ? (t, el) => {
          chip.current = el
          setError('')
          setEditing({ kind: 'row', todo: t })
        }
      : undefined,
    remove: (t) =>
      del.mutate(t.id, { onSuccess: () => toast.success(ttd.row.removed, { duration: 1500 }), onError: fail }),
  }

  const add = (e?: FormEvent) => {
    e?.preventDefault()
    const title = draft.trim()
    if (title === '') return
    if ([...title].length > MAX_TITLE) return setError(ttd.add.tooLong)
    // The time was picked earlier: it may have passed while the page stayed open.
    if (chosen && Date.parse(chosen.remindAt) < wallClock() - PAST_GRACE) {
      setChosen(null)
      return setError(ttd.add.timePassed)
    }
    setError('')
    create.mutate(chosen ? { title, ...chosen } : { title }, {
      onSuccess: () => {
        setDraft('')
        setChosen(null)
        toast.success(ttd.add.added, { duration: 1500 })
      },
      onError: (err) => setError(messageOf(err, ttd.add.failed)),
    })
  }

  const submitPicker = (choice: ReminderChoice) => {
    if (!editing) return
    if (editing.kind === 'new') {
      setChosen(choice)
      setEditing(null)
      return
    }
    change.mutate(
      { todo: editing.todo, change: { ...choice } },
      {
        onSuccess: () => {
          setEditing(null)
          toast.success(ttd.picker.saved, { duration: 1500 })
        },
        onError: (err) => setError(messageOf(err, ttd.picker.failed)),
      },
    )
  }

  const section = (key: 'overdue' | 'today' | 'upcoming' | 'none', list: Todo[]) =>
    list.length > 0 && (
      <section key={key} data-group={key} aria-label={ttd.groups[key]} className="mb-6">
        <h2 className="mb-1 flex items-baseline gap-2 text-xs/4 font-medium text-muted-foreground">
          <span className={key === 'overdue' ? 'text-destructive' : ''}>{ttd.groups[key]}</span>
          <span className="tabular-nums">{list.length}</span>
        </h2>
        <Rows className={`${ROW_LIST} ${ROW_LIST_OUT}`}>
          {list.map((t) => (
            <TodoRow key={t.id} todo={t} now={now} actions={actions} />
          ))}
        </Rows>
      </section>
    )

  const empty = open.isSuccess && items.length === 0
  return (
    <div className="flex min-h-svh flex-col" data-slot="todos-page">
      <TopBar ownBack>
        <BarTitle icon={PAGE_ICONS.todos} of={heading}>
          {ttd.title}
        </BarTitle>
      </TopBar>
      <main className={NARROW_COLUMN}>
        <PageHeading ref={heading}>{ttd.title}</PageHeading>
        <p className="mb-4 text-sm text-muted-foreground">{ttd.description}</p>

        <form onSubmit={add} className="mb-1 flex flex-wrap items-center gap-2" aria-label={ttd.add.label}>
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={ttd.add.placeholder}
            aria-label={ttd.add.label}
            maxLength={MAX_TITLE + 50}
            className="min-w-0 flex-1 basis-44"
          />
          {reminds && (
            <Button
              ref={timeButton}
              type="button"
              variant="outline"
              size="icon"
              aria-label={chosen ? ttd.add.timeSet(whenText(Date.parse(chosen.remindAt), now)) : ttd.add.time}
              title={ttd.add.time}
              aria-pressed={chosen !== null}
              onClick={() => setEditing({ kind: 'new' })}
            >
              <Bell aria-hidden="true" />
            </Button>
          )}
          <Button type="submit" busy={create.isPending && ttd.add.button} disabled={draft.trim() === ''}>
            {ttd.add.button}
          </Button>
        </form>
        <RemindersNotice className="mt-2 mb-3" />
        <Reveal open={chosen !== null}>
          {chosen && (
            <p className="mb-1 flex items-center gap-1 text-xs text-muted-foreground" data-slot="todo-chosen">
              <Bell className="size-3" aria-hidden="true" />
              <time dateTime={chosen.remindAt}>{whenText(Date.parse(chosen.remindAt), now)}</time>
              <button
                type="button"
                aria-label={ttd.picker.cancel}
                title={ttd.picker.cancel}
                onClick={() => setChosen(null)}
                className="inline-flex size-5 items-center justify-center rounded text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 touch-hit"
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            </p>
          )}
        </Reveal>
        <Reveal open={!!error && !editing}>
          <p role="alert" className="mb-1 text-xs text-destructive">
            {error}
          </p>
        </Reveal>

        {filtered && (
          <label className="mt-3 mb-4 flex max-w-64 flex-col gap-1 text-xs text-muted-foreground pointer-coarse:mt-2 pointer-coarse:mb-0 pointer-coarse:max-w-80 pointer-coarse:flex-row pointer-coarse:flex-wrap pointer-coarse:items-center pointer-coarse:gap-x-2 phone:max-w-none">
            <span className="pointer-coarse:shrink-0">{ttd.filter.label}</span>
            {/* The label goes over the select where the text is too large for both on a line. */}
            <NativeSelect
              value={tenant}
              wrapperClassName="pointer-coarse:w-auto pointer-coarse:min-w-0 pointer-coarse:flex-1 pointer-coarse:basis-40"
              onChange={(e) => setParams(e.target.value ? { org: e.target.value } : {})}
            >
              <option value="">{ttd.filter.all}</option>
              <option value={HOME_TENANT}>{ttd.filter.home}</option>
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </NativeSelect>
          </label>
        )}

        <Reveal open={open.data?.pages[0]?.here?.all === false}>
          <p data-slot="todos-kept" className="pt-3 text-sm text-muted-foreground">
            {ttd.list.kept}
          </p>
        </Reveal>

        <div className="mt-4 pointer-coarse:mt-3">
          {open.isPending && <ListSkeleton toolbar={false} />}
          {open.isError && !open.data && (
            <ErrorState error={open.error} message={ttd.list.failed} onRetry={() => void open.refetch()} />
          )}
          {empty && (
            <p className="pb-fade py-6 text-center text-sm text-muted-foreground">
              {reminds ? ttd.list.empty : ttd.phone.empty}
            </p>
          )}
          {/* A to-do that is ticked or given another time moves from group to group. */}
          <Rows as="div">
            {section('overdue', groups.overdue)}
            {section('today', groups.today)}
            {section('upcoming', groups.upcoming)}
            {section('none', groups.none)}
          </Rows>
          {open.hasNextPage && (
            <Button
              variant="outline"
              className="mb-5"
              disabled={open.isFetchingNextPage}
              onClick={() => void open.fetchNextPage()}
            >
              {ttd.list.more}
            </Button>
          )}

          {open.isSuccess && (
            <section data-group="done" aria-label={ttd.groups.done} className="mb-6">
              {/* A row of its own, as tall as the to-dos and with their columns: the mark under the boxes, the arrow under the
                  buttons at the end. It has a ground, so it is seen as something to press. */}
              <h2 className={ROW_LIST_OUT}>
                <button
                  type="button"
                  aria-expanded={doneOpen}
                  onClick={() => setDoneOpen((o) => !o)}
                  className={`${ROW_ONE} flex w-full items-center gap-1 rounded-lg bg-muted pl-0.5 text-left text-sm font-medium outline-none transition-colors hover:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_5%)] focus-visible:ring-2 focus-visible:ring-ring/50 active:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_10%)] pointer-coarse:text-[0.9375rem]`}
                >
                  <span className="flex size-9 shrink-0 items-center justify-center">
                    <CircleCheck
                      className="size-4 text-muted-foreground pointer-coarse:size-[1.125rem]"
                      aria-hidden="true"
                    />
                  </span>
                  <span className="min-w-0 flex-1">{ttd.groups.done}</span>
                  <span className="flex size-9 shrink-0 items-center justify-center">
                    <ChevronRight
                      className={`size-4 text-muted-foreground transition-transform duration-base ease-move ${doneOpen ? 'rotate-90' : ''}`}
                      aria-hidden="true"
                    />
                  </span>
                </button>
              </h2>
              <Reveal open={doneOpen}>
                {/* (Its own flow: a margin at its end counts in its height, so the placeholder can hand its room over.) */}
                <div className="mt-1 flow-root">
                  {done.isPending && <ListSkeleton toolbar={false} rows={2} />}
                  {done.isError && !done.data && (
                    <ErrorState error={done.error} message={ttd.list.failed} onRetry={() => void done.refetch()} />
                  )}
                  {done.isSuccess && doneItems.length === 0 && (
                    <p className="pb-fade text-sm text-muted-foreground">{ttd.list.doneEmpty}</p>
                  )}
                  <Rows className={`${ROW_LIST} ${ROW_LIST_OUT} empty:hidden`}>
                    {doneItems.map((t) => (
                      <TodoRow key={t.id} todo={t} now={now} actions={actions} />
                    ))}
                  </Rows>
                  {done.hasNextPage && (
                    <Button
                      variant="outline"
                      className="mt-2"
                      disabled={done.isFetchingNextPage}
                      onClick={() => void done.fetchNextPage()}
                    >
                      {ttd.list.more}
                    </Button>
                  )}
                </div>
              </Reveal>
            </section>
          )}
        </div>
      </main>
      <ReminderPicker
        open={editing !== null}
        onOpenChange={(o) => {
          if (!o) setEditing(null)
        }}
        anchor={() => (editing?.kind === 'row' ? chip.current : timeButton.current)}
        current={
          editing?.kind === 'row'
            ? { remindAt: editing.todo.remindAt, email: editing.todo.email }
            : chosen
              ? { remindAt: chosen.remindAt, email: chosen.email }
              : null
        }
        emailAllowed={editing?.kind === 'row' ? known(editing.todo.emailAllowed) : siteEmail}
        emailOffBy={editing?.kind === 'row' ? editing.todo.emailOffBy : siteOffBy}
        busy={change.isPending}
        error={editing ? error : ''}
        onSubmit={submitPicker}
      />
    </div>
  )
}
