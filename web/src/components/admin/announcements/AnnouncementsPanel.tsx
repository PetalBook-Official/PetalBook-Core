// The site's announcements in the site's console (docs/api.md, "Announcements"): the list, newest changed first, a new
// one by a dialog, and each on a page of its own (AnnouncementPage).
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAnnouncementList, type AnnouncementItem, type AnnouncementState } from '@/api/announcements'
import { AddButton } from '@/components/people/FormDialog'
import { DataTable, type Column } from '@/components/ui/data-table'
import { FilterChip } from '@/components/ui/filter-chip'
import { ListToolbar } from '@/components/ui/list-toolbar'
import { tan } from '@/i18n/announcements'
import { useTablePrefs } from '@/lib/tablePrefs'
import { absoluteTime, relativeTime } from '@/lib/time'
import { AdminPageActions } from '../AdminPageHeader'
import { StatusDot } from '../StatusDot'
import { useAdminPaths } from '../TenantScope'
import { LevelBadge } from '@/components/announcements/levels'
import { NewAnnouncementDialog } from './NewAnnouncementDialog'

const STATES: AnnouncementState[] = ['draft', 'live', 'withdrawn']
const TONE = { draft: 'neutral', live: 'success', withdrawn: 'warning' } as const
const SEARCH_WAIT = 300

const when = (a: AnnouncementItem) =>
  a.state === 'live' ? a.published! : a.state === 'withdrawn' ? a.withdrawn! : a.updated

export function AnnouncementsPanel() {
  const prefs = useTablePrefs('announcements')
  const { path } = useAdminPaths()
  const navigate = useNavigate()
  const [state, setState] = useState('')
  const [typed, setTyped] = useState('')
  const [q, setQ] = useState('')
  // The cursors of the pages before the one shown.
  const [pages, setPages] = useState<string[]>([])
  const [creating, setCreating] = useState(false)
  useEffect(() => {
    const id = window.setTimeout(() => {
      setQ(typed.trim())
      setPages([])
    }, SEARCH_WAIT)
    return () => window.clearTimeout(id)
  }, [typed])
  const list = useAnnouncementList({ state, q, cursor: pages.at(-1) ?? '', limit: prefs.prefs.pageSize })
  const rows = list.data?.items ?? []
  const to = (a: AnnouncementItem) => path('announcements', a.id)
  const title = (a: AnnouncementItem) => a.title || tan.list.untitled
  const time = (a: AnnouncementItem) => (
    <time dateTime={when(a)} title={absoluteTime(when(a))}>
      {relativeTime(when(a))}
    </time>
  )
  const dot = (a: AnnouncementItem) => <StatusDot tone={TONE[a.state]}>{tan.states[a.state]}</StatusDot>
  const columns: Column<AnnouncementItem>[] = [
    {
      id: 'title',
      header: tan.list.title,
      required: true,
      min: 280,
      cell: (a) => (
        <div className="flex min-w-0 items-center gap-2">
          <LevelBadge kind={a.kind} color={a.color} />
          <Link
            to={to(a)}
            title={title(a)}
            lang={a.lang}
            className="-my-2.5 min-w-0 truncate py-2.5 outline-none hover:underline focus-visible:underline"
          >
            {title(a)}
          </Link>
        </div>
      ),
    },
    { id: 'state', header: tan.list.state, min: 110, priority: 1, cell: dot },
    { id: 'recipients', header: tan.list.recipients, min: 100, priority: 2, cell: () => tan.list.everyone },
    { id: 'time', header: tan.list.time, min: 120, priority: 3, cell: time },
  ]
  return (
    <div className="min-w-0" data-slot="announcements-panel">
      <AdminPageActions>
        <AddButton data-slot="announcement-new" onClick={() => setCreating(true)}>
          {tan.list.add}
        </AddButton>
      </AdminPageActions>
      <DataTable
        toolbar={
          <ListToolbar
            search={{ value: typed, onChange: setTyped, label: tan.list.search, placeholder: tan.list.search }}
          >
            <FilterChip
              name="state"
              label={tan.list.stateFilter}
              allLabel={tan.list.all}
              value={state}
              onChange={(v) => {
                setState(v)
                setPages([])
              }}
              options={STATES.map((s) => ({ value: s, label: tan.states[s] }))}
            />
          </ListToolbar>
        }
        card={{
          onOpen: (a) => void navigate(to(a)),
          render: (a) => (
            <>
              <div className="flex min-w-0 items-center gap-2">
                <LevelBadge kind={a.kind} color={a.color} />
              </div>
              <div lang={a.lang} className="mt-1 line-clamp-2 text-sm break-words">
                {title(a)}
              </div>
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                {dot(a)}
                <span aria-hidden="true">·</span>
                <span>{tan.list.everyone}</span>
                <span aria-hidden="true">·</span>
                {time(a)}
              </div>
            </>
          ),
        }}
        prefs={prefs}
        columns={columns}
        rows={rows}
        rowId={(a) => a.id}
        rowLabel={title}
        rowAttrs={(a) => ({ 'data-slot': 'announcement-row', 'data-announcement': a.id, 'data-state': a.state })}
        loading={list.isPending}
        fetching={list.isPlaceholderData}
        error={list.isError && !list.data ? tan.list.loadFailed : undefined}
        onRetry={() => void list.refetch()}
        empty={<span data-slot="announcements-empty">{state || q ? tan.list.none : tan.list.empty}</span>}
        paging={{
          page: pages.length + 1,
          hasPrev: pages.length > 0,
          hasNext: !!list.data?.next && !list.isPlaceholderData,
          onPrev: () => setPages((p) => p.slice(0, -1)),
          onNext: () => setPages((p) => [...p, list.data!.next]),
        }}
      />
      {creating && <NewAnnouncementDialog onClose={() => setCreating(false)} />}
    </div>
  )
}
