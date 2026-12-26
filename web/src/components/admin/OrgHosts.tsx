import { useState } from 'react'
import { ExternalLink, Globe, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useHostChange, useTenantHosts } from '@/api/admin'
import { ApiError } from '@/api/client'
import { useSession } from '@/api/hooks'
import type { DomainCheck, TenantHost } from '@/api/types'
import { Field, FormNotice } from '@/components/auth/Field'
import { AddButton, FormDialog } from '@/components/people/FormDialog'
import { ErrorState } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { SettingsSection } from '@/components/settings/SettingsParts'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Reveal, Rows } from '@/components/ui/motion'
import { ownTenantOf } from '@/lib/access'
import { absoluteTime, relativeTime } from '@/lib/time'
import { tdom } from '@/i18n/domains'
import { thost } from '@/i18n/hosts'
import { StatusBadge } from './StatusBadge'
import { RecordField, secondsUntil, useNowUntil } from './DomainsSection'
import { useScope } from './TenantScope'
import { CARD_EDGE } from '@/lib/density'

const th = thost
const td = tdom

// The client already put the refusal in the page's words (apiErrors).
const explain = (e: unknown): string => (e instanceof ApiError ? e.message || th.failed : th.failed)

// The organization's own addresses, in its console (Settings, Hosts): the tenant whose scope the console is in, or the
// administrator's own.
export function OrgHosts() {
  const scope = useScope()
  const own = ownTenantOf(useSession().data?.user)?.id ?? ''
  return (
    <div className="max-w-3xl">
      <HostsSection tenant={scope ?? own} />
    </div>
  )
}

// The address the site gives the organization (read only), then its own domains: each with its state, what to set in
// DNS, "Check now" and removal; and the form that adds one. The TXT code is shown only by the answer that adds the
// host (the server keeps a hash), so the records are kept here, in the page, for as long as it is open.
export function HostsSection({ tenant }: { tenant: string }) {
  const q = useTenantHosts(tenant)
  // What an add answered, by host: the code and the records, which no later answer has.
  const [fresh, setFresh] = useState<Record<string, TenantHost>>({})
  // When "Check now" may be asked again, by host (from the answers and a 429's Retry-After), in ms.
  const [cooldown, setCooldown] = useState<Record<string, number>>({})
  const until = (h: TenantHost) =>
    Math.max(h.nextCheckAllowedAt ? Date.parse(h.nextCheckAllowedAt) : 0, cooldown[h.host] ?? 0)
  const [now, refresh] = useNowUntil(Math.max(0, ...(q.data?.hosts ?? []).map(until)))

  if (q.isPending) return <SectionSkeleton />
  if (q.isError) return <ErrorState error={q.error} message={th.loadFailed} onRetry={() => void q.refetch()} />
  const { hosts, slugHost, serverHost, max } = q.data
  return (
    <SettingsSection title={th.title} description={th.help} id={`hosts-${tenant}`}>
      <div className="grid min-w-0 gap-4" data-slot="tenant-hosts">
        {slugHost !== null && (
          <div
            className={`flex min-w-0 flex-col gap-1 rounded-lg border p-4 ${CARD_EDGE}`}
            data-slot="host-slug"
            data-host={slugHost}
          >
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Globe className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 text-sm font-medium break-all">{slugHost}</span>
              <Badge variant="secondary">{th.slug.badge}</Badge>
            </div>
            <p className="text-xs text-muted-foreground">{th.slug.help}</p>
          </div>
        )}
        <div className="grid min-w-0 gap-3">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <h4 className="min-w-0 text-sm font-medium">{th.own}</h4>
            <AddHost
              tenant={tenant}
              full={hosts.length >= max}
              onAdded={(h) => setFresh((f) => ({ ...f, [h.host]: h }))}
            />
          </div>
          {hosts.length >= max && (
            <p className="pb-fade text-xs text-muted-foreground" data-slot="hosts-full">
              {th.add.full(max)}
            </p>
          )}
          {hosts.length === 0 && (
            <p className="pb-fade text-sm text-muted-foreground" data-slot="hosts-empty">
              {th.empty}
            </p>
          )}
          <Rows className="grid min-w-0 gap-3 empty:hidden" data-slot="hosts">
            {hosts.map((h) => (
              <HostCard
                key={h.host}
                tenant={tenant}
                h={h}
                fresh={fresh[h.host]}
                serverHost={serverHost}
                wait={secondsUntil(until(h), now)}
                onCooldown={(at) => {
                  setCooldown((c) => ({ ...c, [h.host]: at }))
                  refresh()
                }}
                onRemoved={() => setFresh((f) => Object.fromEntries(Object.entries(f).filter(([k]) => k !== h.host)))}
              />
            ))}
          </Rows>
        </div>
      </div>
    </SettingsSection>
  )
}

function AddHost({ tenant, full, onAdded }: { tenant: string; full: boolean; onAdded: (h: TenantHost) => void }) {
  const change = useHostChange(tenant)
  const [open, setOpen] = useState(false)
  const [host, setHost] = useState('')
  const [error, setError] = useState('')
  const submit = () => {
    setError('')
    change.mutate(
      { op: 'add', host: host.trim() },
      {
        onSuccess: (h) => {
          setHost('')
          setOpen(false)
          if (h) {
            onAdded(h)
            toast.success(th.add.added(h.display))
          }
        },
        onError: (err) => setError(explain(err)),
      },
    )
  }
  return (
    <>
      <AddButton
        data-add="host"
        disabled={full}
        onClick={() => {
          setError('')
          setOpen(true)
        }}
      >
        {th.add.title}
      </AddButton>
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title={th.add.title}
        description={th.add.help}
        cancel={td.remove.cancel}
        submit={change.isPending ? th.add.adding : th.add.submit}
        busy={change.isPending}
        disabled={host.trim() === ''}
        onSubmit={submit}
        error={error}
        slot="host-add"
      >
        <Field
          label={th.add.label}
          value={host}
          onChange={(e) => setHost(e.target.value)}
          placeholder={th.add.placeholder}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          inputMode="url"
          aria-invalid={error ? true : undefined}
        />
      </FormDialog>
    </>
  )
}

function StateBadge({ h }: { h: TenantHost }) {
  if (h.state === 'verified')
    return (
      <StatusBadge tone="success" icon={ShieldCheck} data-slot="host-state" data-state="verified">
        {th.states.verified}
      </StatusBadge>
    )
  if (h.state === 'missing')
    return (
      <StatusBadge tone="danger" data-slot="host-state" data-state="missing">
        {th.states.missing(h.missingSince ? absoluteTime(h.missingSince) : '')}
      </StatusBadge>
    )
  return (
    <StatusBadge tone="warning" data-slot="host-state" data-state="unverified">
      {th.states.unverified}
    </StatusBadge>
  )
}

// What the last check found, in the words the email domains use.
function CheckLine({ c }: { c: NonNullable<TenantHost['lastCheck']> }) {
  const via = c.via === 'cname' ? 'CNAME' : 'TXT'
  const text = c.result === 'found' ? td.check.results.found(via) : td.check.results[c.result]
  return (
    <div className="grid min-w-0 gap-0.5 text-xs" data-slot="host-check" data-result={c.result}>
      <p className="text-muted-foreground">
        {td.check.last(relativeTime(c.at), td.check.by[c.by as DomainCheck['by']] ?? c.by)}
      </p>
      <p className={c.result === 'found' ? '' : 'text-danger-text'}>{text}</p>
      {c.result === 'wrong_value' &&
        c.seen.map((v) => (
          <code key={v} className="font-mono break-all text-muted-foreground">
            {v}
          </code>
        ))}
      {c.result === 'dns_error' && c.error && (
        <code className="font-mono break-all text-muted-foreground">{c.error}</code>
      )}
    </div>
  )
}

// What to set in DNS: point the name at the server (a CNAME), and prove it with the TXT record. The record's value is
// there only while the page holds the answer that added the host.
function DnsHelp({ h, fresh, serverHost }: { h: TenantHost; fresh?: TenantHost; serverHost: string | null }) {
  const txt = fresh?.records?.txt
  return (
    <div className={`grid min-w-0 gap-3 rounded-lg border p-3 ${CARD_EDGE}`} data-slot="host-dns">
      <p className="text-sm font-medium">{th.dns.title}</p>
      <div className="grid min-w-0 gap-2" data-record="cname">
        <p className="text-xs">{serverHost ? th.dns.cname(h.display, serverHost) : th.dns.cnameNone(h.display)}</p>
        {serverHost && <RecordField label="CNAME" text={serverHost} />}
      </div>
      <div className="grid min-w-0 gap-2" data-record="txt">
        <p className="text-xs">{txt ? th.dns.txt : th.dns.notShown}</p>
        {txt ? (
          <>
            <RecordField label={th.dns.txtName} text={txt.name} />
            <RecordField label={th.dns.txtValue} text={txt.value} />
            <p className="text-xs text-muted-foreground" data-slot="host-code-once">
              {th.dns.shownOnce}
            </p>
          </>
        ) : (
          <>
            <RecordField label={th.dns.txtName} text={h.recordName} />
            <p className="text-xs text-muted-foreground" data-slot="host-code-hidden">
              {th.dns.lostCode}
            </p>
          </>
        )}
      </div>
      {h.state === 'unverified' && h.codeExpires && (
        <p className={`text-xs ${h.codeExpired ? 'text-danger-text' : 'text-muted-foreground'}`} data-slot="host-code">
          {h.codeExpired ? th.dns.expired : th.dns.valid(absoluteTime(h.codeExpires))}
        </p>
      )}
    </div>
  )
}

function HostCard({
  tenant,
  h,
  fresh,
  serverHost,
  wait,
  onCooldown,
  onRemoved,
}: {
  tenant: string
  h: TenantHost
  fresh?: TenantHost
  serverHost: string | null
  wait: number
  onCooldown: (until: number) => void
  onRemoved: () => void
}) {
  const change = useHostChange(tenant)
  const [message, setMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null)
  const [removing, setRemoving] = useState(false)
  const held = h.state === 'verified' || h.state === 'missing'
  const busy = change.isPending
  const fail = (e: unknown) => {
    if (e instanceof ApiError && e.code === 'rate_limited') {
      onCooldown(Date.now() + (e.retryAfter ?? 60) * 1000)
      setMessage({ tone: 'info', text: th.check.tooSoon })
    } else setMessage({ tone: 'error', text: explain(e) })
  }
  const check = () => {
    setMessage(null)
    change.mutate(
      { op: 'check', host: h.host },
      {
        onSuccess: (r) => {
          onCooldown(Date.now() + 60_000)
          if (r && r.state === 'verified' && !held) toast.success(th.check.verified(r.display))
        },
        onError: fail,
      },
    )
  }
  const remove = () =>
    change.mutate(
      { op: 'delete', host: h.host },
      {
        onSuccess: () => {
          onRemoved()
          toast.success(th.remove.done(h.display))
        },
        onError: fail,
      },
    )
  return (
    <li
      className={`grid min-w-0 gap-3 rounded-lg border p-4 ${CARD_EDGE}`}
      data-slot="host"
      data-host={h.host}
      data-state={h.state}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="min-w-0 text-sm font-medium break-all">{h.display}</span>
        <StateBadge h={h} />
        {h.url && h.state === 'verified' && (
          <a
            href={h.url}
            target="_blank"
            rel="noreferrer"
            aria-label={th.open(h.display)}
            title={th.open(h.display)}
            className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted touch-hit"
          >
            <ExternalLink className="size-4" aria-hidden="true" />
          </a>
        )}
      </div>
      <Reveal open={h.state === 'missing'}>
        {h.state === 'missing' && <p className="text-xs text-danger-text">{td.check.missingHelp}</p>}
      </Reveal>
      <Reveal open={h.state !== 'verified'}>
        {h.state !== 'verified' && <DnsHelp h={h} fresh={fresh} serverHost={serverHost} />}
      </Reveal>
      <Reveal open={!!h.lastCheck}>{h.lastCheck && <CheckLine c={h.lastCheck} />}</Reveal>
      {held && h.nextCheckAt && (
        <p className="text-xs text-muted-foreground">{td.check.nextDaily(absoluteTime(h.nextCheckAt))}</p>
      )}
      <FormNotice tone={message?.tone}>{message?.text}</FormNotice>
      <div className="flex min-w-0 flex-col gap-2 @xl:flex-row @xl:flex-wrap">
        <Button
          type="button"
          size="sm"

          busy={busy && change.variables?.op === 'check' && td.check.checking}
          disabled={busy || wait > 0 || (!held && h.codeExpired)}
          onClick={check}
          data-slot="check-now"
          aria-live="polite"
        >
          <RefreshCw aria-hidden="true" />
          {wait > 0 ? td.check.again(wait) : td.check.now}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="@xl:ml-auto"
          // A verified one is removed from the dialog, which closes at once.
          busy={!held && busy && change.variables?.op === 'delete' && th.remove.action}
          disabled={busy}
          aria-label={th.remove.label(h.display)}
          onClick={() => (held ? setRemoving(true) : remove())}
        >
          <Trash2 aria-hidden="true" />
          {th.remove.action}
        </Button>
      </div>
      <AlertDialog open={removing} onOpenChange={setRemoving}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-all">{th.remove.title(h.display)}</AlertDialogTitle>
            <AlertDialogDescription>{held ? th.remove.verifiedBody : th.remove.body}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{td.remove.cancel}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={remove}>
              {th.remove.action}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  )
}
