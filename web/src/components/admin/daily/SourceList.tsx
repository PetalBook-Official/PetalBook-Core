import { useMemo, useState } from 'react'
import { ChevronDown, Pencil, Plus, Trash2 } from 'lucide-react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { useDeleteDailyApi, useDeleteDailyLines, useSaveDailyApi, useSaveDailyProvider } from '@/api/admin'
import type { AdminDaily, DailyApi, DailyProvider, DailyScopeData } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import { DataTable, RowAction, type Column } from '@/components/ui/data-table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { FilterChip } from '@/components/ui/filter-chip'
import { ListToolbar } from '@/components/ui/list-toolbar'
import { Switch } from '@/components/ui/switch'
import { useTablePrefs } from '@/lib/tablePrefs'
import { AdminPageActions } from '../AdminPageHeader'
import { RowActionsMenu, type MenuAction } from '../RowActionsMenu'
import { StatusDot } from '../StatusDot'
import { useAdminPaths } from '../TenantScope'
import { ApiDrawer, formOf, payloadOf } from './ApiDrawer'
import { LinesDrawer } from './LinesDrawer'
import { d, message } from './words'

// What the list needs of the daily text: the site's has the lines and what spaces may do; an organisation's has neither.
export type SourceData = DailyScopeData & { lines?: AdminDaily['lines']; allow?: AdminDaily['allow'] }

// One source of the text in a row of the list.
type Source =
  | { kind: 'builtin'; id: string; provider: DailyProvider }
  | { kind: 'lines'; id: string; lang: string; count: number }
  | { kind: 'api'; id: string; api: DailyApi }

const TYPES = ['builtin', 'lines', 'api'] as const

// Everything that supplies the daily text, in one list: the services the server knows how to ask (switched on and off),
// the administrators' own lines (one row for each language that has some) and the external interfaces they wrote. A
// switch acts at once; editing opens a drawer; what removes something is under "⋯" and asks again. The site's list
// has the lines; an organisation's has its own interfaces only (`tenant`).
export function SourceList({ data, tenant }: { data: SourceData; tenant?: string }) {
  const prefs = useTablePrefs(tenant ? 'daily-sources-org' : 'daily-sources')
  const { path } = useAdminPaths()
  const saveProvider = useSaveDailyProvider(tenant)
  const saveApi = useSaveDailyApi(tenant)
  const [error, setError] = useState('')
  const [text, setText] = useState('')
  const [type, setType] = useState('')
  const [state, setState] = useState('')
  // The drawer that is open: an interface (null: a new one) or the lines of a language.
  const [api, setApi] = useState<{ api: DailyApi | null } | null>(null)
  const [lines, setLines] = useState<{ lang: string } | null>(null)
  const [deleting, setDeleting] = useState<Source | null>(null)
  const withLines = data.lines !== undefined

  const all = useMemo<Source[]>(() => {
    const out: Source[] = data.providers.map((p) => ({ kind: 'builtin', id: p.id, provider: p }))
    if (data.lines) {
      const langs = ['', ...data.languages, ...Object.keys(data.lines.byLang)]
      for (const lang of [...new Set(langs)]) {
        const count = data.lines.byLang[lang] ?? 0
        if (count > 0) out.push({ kind: 'lines', id: `lines:${lang}`, lang, count })
      }
    }
    // The built-in interfaces have their rows above; these are the ones the administrators wrote.
    for (const a of data.apis) if (!a.builtin) out.push({ kind: 'api', id: a.id, api: a })
    return out
  }, [data])

  const nameOf = (s: Source) =>
    s.kind === 'builtin' ? s.provider.name : s.kind === 'api' ? s.api.name : d.list.linesName(s.lang)
  const languagesOf = (s: Source) =>
    s.kind === 'builtin'
      ? s.provider.languages.join(', ')
      : s.kind === 'api'
        ? s.api.lang || d.allLanguages
        : s.lang || d.allLanguages
  const on = (s: Source) => (s.kind === 'builtin' ? s.provider.enabled : s.kind === 'api' ? s.api.enabled : s.count > 0)

  const needle = text.trim().toLowerCase()
  const rows = all.filter(
    (s) =>
      (!type || s.kind === type) &&
      (!state || (state === 'on') === on(s)) &&
      (!needle ||
        nameOf(s).toLowerCase().includes(needle) ||
        s.id.toLowerCase().includes(needle) ||
        languagesOf(s).toLowerCase().includes(needle)),
  )

  // A switch acts at once, as it always did: the answer is the toast, a refusal stays above the list.
  const busy = saveProvider.isPending || saveApi.isPending
  const toggle = (s: Source, next: boolean) => {
    setError('')
    const done = () => toast.success(next ? d.list.switchedOn(nameOf(s)) : d.list.switchedOff(nameOf(s)))
    if (s.kind === 'builtin')
      saveProvider.mutate({ id: s.id, enabled: next }, { onSuccess: done, onError: (e) => setError(message(e)) })
    else if (s.kind === 'api')
      saveApi.mutate(payloadOf({ ...formOf(s.api), enabled: next }, s.api.url), {
        onSuccess: done,
        onError: (e) => setError(message(e)),
      })
  }
  const switchFor = (s: Source) =>
    s.kind === 'lines' ? null : (
      <Switch
        checked={on(s)}
        disabled={busy}
        aria-label={s.kind === 'builtin' ? d.builtinOn(nameOf(s)) : d.list.apiOn(nameOf(s))}
        onCheckedChange={(next) => toggle(s, next)}
      />
    )
  const dot = (s: Source) =>
    s.kind === 'lines' ? (
      <StatusDot tone={s.count > 0 ? 'success' : 'neutral'}>{d.list.linesCount(s.count)}</StatusDot>
    ) : (
      <StatusDot tone={on(s) ? 'success' : 'neutral'}>{on(s) ? d.enabledOn : d.enabledOff}</StatusDot>
    )
  const open = (s: Source) => {
    if (s.kind === 'api') setApi({ api: s.api })
    else if (s.kind === 'lines') setLines({ lang: s.lang })
  }

  const menuActions = (s: Source): MenuAction[] =>
    s.kind === 'api'
      ? [
          {
            label: on(s) ? d.list.switchOff : d.list.switchOn,
            disabled: busy,
            onSelect: () => toggle(s, !on(s)),
          },
          { label: d.delete, icon: <Trash2 />, danger: true, separated: true, onSelect: () => setDeleting(s) },
        ]
      : s.kind === 'lines'
        ? [{ label: d.list.deleteLines, icon: <Trash2 />, danger: true, onSelect: () => setDeleting(s) }]
        : []
  const menu = (s: Source) =>
    s.kind === 'builtin' ? null : <RowActionsMenu label={d.list.menuFor(nameOf(s))} actions={menuActions(s)} />
  const editIcon = (s: Source) => (
    <RowAction
      iconOnly
      icon={<Pencil aria-hidden="true" />}
      label={d.list.edit}
      ariaLabel={d.list.editFor(nameOf(s))}
      onClick={() => open(s)}
    />
  )

  const columns: Column<Source>[] = [
    {
      id: 'name',
      header: d.list.cols.name,
      required: true,
      weight: 4,
      min: 200,
      cell: (s) => (
        <div className="min-w-0">
          {s.kind === 'builtin' ? (
            <div className="truncate text-sm font-medium">{s.provider.name}</div>
          ) : (
            <button
              type="button"
              onClick={() => open(s)}
              className="-my-2 block max-w-full truncate rounded-sm py-2 text-left text-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              {nameOf(s)}
            </button>
          )}
          {s.kind === 'api' && <div className="truncate font-mono text-xs text-muted-foreground">{s.id}</div>}
          {s.kind === 'builtin' && <ProviderAbout provider={s.provider} />}
        </div>
      ),
    },
    {
      id: 'type',
      header: d.list.cols.type,
      weight: 1.5,
      min: 120,
      priority: 3,
      cell: (s) => d.list.types[s.kind],
    },
    {
      id: 'languages',
      header: d.list.cols.languages,
      weight: 1.5,
      min: 120,
      priority: 2,
      cell: (s) => languagesOf(s),
    },
    {
      id: 'status',
      header: d.list.cols.status,
      weight: 2,
      min: 170,
      priority: 1,
      cell: (s) => (
        <span className="flex items-center gap-2">
          {switchFor(s)}
          {dot(s)}
        </span>
      ),
    },
  ]

  return (
    <div className="min-w-0 space-y-4" data-slot="daily-sources">
      <AdminPageActions>
        {withLines ? (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" className="h-10" />}>
              <Plus aria-hidden="true" />
              {d.list.add}
              <ChevronDown aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
              <DropdownMenuItem className="min-h-10" onClick={() => setApi({ api: null })}>
                {d.list.addApi}
              </DropdownMenuItem>
              <DropdownMenuItem className="min-h-10" onClick={() => setLines({ lang: '' })}>
                {d.list.addLines}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <Button type="button" className="h-10" onClick={() => setApi({ api: null })}>
            <Plus aria-hidden="true" />
            {d.addApi}
          </Button>
        )}
      </AdminPageActions>
      {data.allow?.api === false && (
        <p
          role="note"
          data-slot="daily-api-locked"
          className="rounded-lg border bg-muted/40 p-3 text-sm break-words text-muted-foreground"
        >
          {d.list.apiLocked}{' '}
          <Link to={path('daily', 'settings')} className="underline">
            {d.list.apiLockedLink}
          </Link>
        </p>
      )}
      <FormMessage>{error}</FormMessage>
      <DataTable
        toolbar={
          <ListToolbar
            search={{
              value: text,
              onChange: setText,
              label: d.list.search,
              placeholder: d.list.searchPlaceholder,
            }}
            help={
              <div className="grid gap-2">
                {!tenant && <p>{d.help}</p>}
                <p>{d.builtinHelp}</p>
                <p>{d.apisHelp}</p>
              </div>
            }
            active={type !== '' || state !== ''}
            onClear={() => {
              setType('')
              setState('')
            }}
            trailing={
              data.lines && (
                <span className="px-2 text-xs text-muted-foreground" data-slot="lines-total">
                  {d.linesTotal(data.lines.total, data.lines.max)}
                </span>
              )
            }
          >
            <FilterChip
              name="type"
              label={d.list.typeLabel}
              allLabel={d.list.typeAll}
              value={type}
              onChange={setType}
              options={TYPES.filter((k) => k !== 'lines' || withLines).map((k) => ({
                value: k,
                label: d.list.types[k],
              }))}
            />
            <FilterChip
              name="state"
              label={d.list.statusLabel}
              allLabel={d.list.statusAll}
              value={state}
              onChange={setState}
              options={[
                { value: 'on', label: d.list.statusOn },
                { value: 'off', label: d.list.statusOff },
              ]}
            />
          </ListToolbar>
        }
        card={{
          onOpen: open,
          canOpen: (s) => s.kind !== 'builtin',
          render: (s) => (
            <>
              <div className="truncate font-medium">{nameOf(s)}</div>
              <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                <span>{d.list.types[s.kind]}</span>
                <span aria-hidden="true">·</span>
                <span className="break-all">{languagesOf(s)}</span>
              </div>
              {s.kind === 'builtin' && <ProviderAbout provider={s.provider} />}
              <div className="mt-1 text-xs">{dot(s)}</div>
            </>
          ),
          actions: (s) => (s.kind === 'builtin' ? switchFor(s) : menu(s)),
        }}
        prefs={prefs}
        columns={columns}
        rows={rows}
        rowId={(s) => s.id}
        rowLabel={nameOf}
        rowAttrs={(s): Record<string, string> =>
          s.kind === 'builtin'
            ? { 'data-provider': s.id }
            : s.kind === 'api'
              ? { 'data-api': s.id }
              : { 'data-lines': s.lang }
        }
        empty={text || type || state ? d.list.noMatch : d.list.empty}
        actions={(s) =>
          s.kind === 'builtin' ? null : (
            <>
              {editIcon(s)}
              {menu(s)}
            </>
          )
        }
      />
      {api && <ApiDrawer api={api.api} data={data} tenant={tenant} onClose={() => setApi(null)} />}
      {lines && data.lines && (
        <LinesDrawer
          data={{ languages: data.languages, lines: data.lines }}
          lang={lines.lang}
          onClose={() => setLines(null)}
        />
      )}
      {deleting && deleting.kind !== 'builtin' && (
        <DeleteSource source={deleting} name={nameOf(deleting)} tenant={tenant} onClose={() => setDeleting(null)} />
      )}
    </div>
  )
}

// The question before an interface, or the lines of a language, are removed.
function DeleteSource({
  source,
  name,
  tenant,
  onClose,
}: {
  source: Exclude<Source, { kind: 'builtin' }>
  name: string
  tenant?: string
  onClose: () => void
}) {
  const delApi = useDeleteDailyApi(tenant)
  const delLines = useDeleteDailyLines()
  const [error, setError] = useState('')
  const pending = delApi.isPending || delLines.isPending
  const run = () => {
    setError('')
    const o = {
      onSuccess: () => {
        toast.success(source.kind === 'api' ? d.deleted : d.linesDeleted)
        onClose()
      },
      onError: (e: unknown) => setError(message(e)),
    }
    if (source.kind === 'api') delApi.mutate(source.id, o)
    else delLines.mutate(source.lang, o)
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent sheet data-slot="daily-delete">
        <DialogHeader>
          <DialogTitle>
            {source.kind === 'api' ? d.list.deleteApiTitle(name) : d.list.deleteLinesTitle(name)}
          </DialogTitle>
          <DialogDescription>
            {source.kind === 'api' ? d.list.deleteApiHelp : d.list.deleteLinesHelp(source.count)}
          </DialogDescription>
        </DialogHeader>
        <FormMessage>{error}</FormMessage>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {d.cancel}
          </Button>
          <Button type="button" variant="destructive" disabled={pending} onClick={run}>
            {d.delete}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// What a built-in interface says about itself: its note in full (it wraps; nothing is only on hover) and a link to the
// service's website. In a table row and on a phone's card.
function ProviderAbout({ provider }: { provider: DailyProvider }) {
  return (
    <>
      <div className="text-xs break-words text-muted-foreground">{provider.note}</div>
      <a
        href={provider.site}
        target="_blank"
        rel="noreferrer noopener"
        className="block text-xs break-all text-muted-foreground underline"
      >
        {d.builtinSite}: {provider.site}
      </a>
    </>
  )
}
