import { useId, useState } from 'react'
import { ArrowRightLeft } from 'lucide-react'
import { toast } from 'sonner'
import { useAssignDomain, useSiteDomains, useTenants } from '@/api/admin'
import { ApiError } from '@/api/client'
import type { TenantDomain } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import { DataTable, type Column } from '@/components/ui/data-table'
import { FilterChip } from '@/components/ui/filter-chip'
import { ListToolbar } from '@/components/ui/list-toolbar'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { tdom } from '@/i18n/domains'
import { tc } from '@/i18n/console'
import { absoluteTime } from '@/lib/time'
import { useTablePrefs } from '@/lib/tablePrefs'
import { MixedBadge } from './DomainsSection'
import { RowActionsMenu } from './RowActionsMenu'
import { StatusDot } from './StatusDot'
import type { StatusTone } from './StatusBadge'

// The site's list of every organization's email domains (Tenants, Email domains), and the transfer of a verified one
// to another organization. A domain whose label mixes scripts carries a warning here and in the transfer dialog.

const ts = tdom.site

const tl = tc.lists.domains
const TONE: Record<TenantDomain['state'], StatusTone> = {
  verified: 'success',
  missing: 'danger',
  lapsed: 'danger',
  unverified: 'warning',
}

// A domain's state as a dot and its word (the word of a missing one says since when).
function DomainDot({ d }: { d: TenantDomain }) {
  const word =
    d.state === 'missing'
      ? tdom.states.missing(d.missingSince ? absoluteTime(d.missingSince) : '')
      : tdom.states[d.state]
  return (
    <span data-slot="domain-state" data-state={d.state} className="inline-flex min-w-0">
      <StatusDot tone={TONE[d.state]}>{word}</StatusDot>
    </span>
  )
}

export function SiteDomains() {
  const q = useSiteDomains()
  const prefs = useTablePrefs('site-domains')
  const [moving, setMoving] = useState<TenantDomain | null>(null)
  const [text, setText] = useState('')
  const [state, setState] = useState('')
  const needle = text.trim().toLowerCase()
  const all = q.data?.pages.flatMap((p) => p.domains) ?? []
  const rows = all.filter(
    (d) =>
      (!state || d.state === state) &&
      (!needle ||
        d.domain.toLowerCase().includes(needle) ||
        d.display.toLowerCase().includes(needle) ||
        (d.tenant?.name ?? '').toLowerCase().includes(needle)),
  )
  // Moving a domain to another organization is under "⋯", and asks which one in its dialog.
  const menu = (d: TenantDomain) =>
    d.state === 'verified' || d.state === 'missing' ? (
      <RowActionsMenu
        label={tl.pickLabel(d.display)}
        actions={[{ label: ts.transfer, icon: <ArrowRightLeft />, onSelect: () => setMoving(d) }]}
      />
    ) : null
  const columns: Column<TenantDomain>[] = [
    {
      id: 'domain',
      header: tl.cols.domain,
      required: true,
      min: 220,
      weight: 4,
      cell: (d) => (
        <div className="min-w-0">
          <div className="truncate font-medium">{d.display}</div>
          {d.display !== d.domain && (
            <div className="truncate font-mono text-xs text-muted-foreground">{tdom.punycode(d.domain)}</div>
          )}
        </div>
      ),
    },
    {
      id: 'status',
      header: tl.cols.status,
      min: 160,
      weight: 2,
      priority: 1,
      cell: (d) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <DomainDot d={d} />
          <MixedBadge d={d} />
        </span>
      ),
    },
    {
      id: 'tenant',
      header: tl.cols.tenant,
      min: 140,
      weight: 2,
      priority: 2,
      cell: (d) => d.tenant?.name ?? d.tenant?.id ?? '',
    },
  ]
  return (
    <div className="min-w-0 space-y-4" data-slot="site-domains">
      <DataTable
        toolbar={
          <ListToolbar
            search={{ value: text, onChange: setText, label: tl.search, placeholder: tl.searchPlaceholder }}
            help={<p>{ts.help}</p>}
            active={state !== ''}
            onClear={() => setState('')}
          >
            <FilterChip
              name="state"
              label={tl.state}
              allLabel={tl.stateAll}
              value={state}
              onChange={setState}
              options={[
                { value: 'verified', label: tdom.states.verified },
                { value: 'unverified', label: tdom.states.unverified },
                { value: 'lapsed', label: tdom.states.lapsed },
                { value: 'missing', label: tdom.states.missing('').trim() },
              ]}
            />
          </ListToolbar>
        }
        card={{
          render: (d) => (
            <>
              <div className="truncate font-medium">{d.display}</div>
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                <DomainDot d={d} />
                <MixedBadge d={d} />
                <span aria-hidden="true">·</span>
                <span className="truncate">{d.tenant?.name ?? d.tenant?.id ?? ''}</span>
              </div>
            </>
          ),
          actions: menu,
        }}
        prefs={prefs}
        columns={columns}
        rows={rows}
        rowId={(d) => `${d.domain}/${d.tenant?.id ?? ''}`}
        rowLabel={(d) => d.display}
        rowAttrs={(d) => ({ 'data-slot': 'site-domain', 'data-domain': d.domain })}
        loading={q.isPending}
        error={q.isError ? ts.loadFailed : undefined}
        onRetry={() => void q.refetch()}
        empty={text || state ? tc.lists.noMatch : ts.empty}
        actions={menu}
      />
      {q.hasNextPage && (
        <div className="flex flex-wrap items-center gap-3">
          {(text !== '' || state !== '') && (
            <p className="text-xs text-muted-foreground" data-slot="site-domains-partial">
              {tl.partial(all.length)}
            </p>
          )}
          <Button
            type="button"
            variant="outline"
            className="h-10 sm:h-9"
            disabled={q.isFetchingNextPage}
            onClick={() => void q.fetchNextPage()}
          >
            {ts.more}
          </Button>
        </div>
      )}
      <Dialog open={moving !== null} onOpenChange={(open) => !open && setMoving(null)}>
        <DialogContent>
          {moving && <TransferForm key={moving.domain} d={moving} onClose={() => setMoving(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function TransferForm({ d, onClose }: { d: TenantDomain; onClose: () => void }) {
  const tenants = useTenants()
  const assign = useAssignDomain()
  const [to, setTo] = useState('')
  const [error, setError] = useState('')
  const id = useId()
  const others = (tenants.data ?? []).filter((t) => t.id !== d.tenant?.id)
  const go = () => {
    setError('')
    assign.mutate(
      { domain: d.domain, tenant: to },
      {
        onSuccess: () => {
          toast.success(ts.done(d.display, others.find((t) => t.id === to)?.name ?? to))
          onClose()
        },
        onError: (e) => setError(e instanceof ApiError ? e.message : tdom.failed),
      },
    )
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle className="break-all">{ts.transferTitle(d.display)}</DialogTitle>
        <DialogDescription>{ts.transferHelp}</DialogDescription>
      </DialogHeader>
      {d.mixedScript && (
        <div className="grid gap-1 rounded-md border border-danger/40 bg-danger-soft p-3" data-slot="transfer-mixed">
          <MixedBadge d={d} />
          <p className="text-sm break-words">{tdom.mixedHelp}</p>
        </div>
      )}
      <div className="grid gap-1.5">
        <Label htmlFor={id}>{ts.to}</Label>
        <NativeSelect id={id} value={to} onChange={(e) => setTo(e.target.value)} className="text-base sm:text-sm">
          <option value="">{ts.pick}</option>
          {others.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} ({t.slug})
            </option>
          ))}
        </NativeSelect>
      </div>
      <FormMessage>{error}</FormMessage>
      <DialogFooter>
        <Button type="button" variant="outline" className="h-10 sm:h-9" onClick={onClose}>
          {ts.cancel}
        </Button>
        <Button type="button" className="h-10 sm:h-9" disabled={!to || assign.isPending} onClick={go}>
          {ts.confirm}
        </Button>
      </DialogFooter>
    </>
  )
}
