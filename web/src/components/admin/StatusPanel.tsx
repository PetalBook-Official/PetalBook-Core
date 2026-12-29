import { Link } from 'react-router'
import { RefreshCw, TriangleAlert } from 'lucide-react'
import { useAdminStatus, useServerWork } from '@/api/admin'
import type { LegalNotice, LegalStatus } from '@/api/types'
import { adminPath } from '@/lib/urls'
import { groupOfKey } from './settings/categories'
import { ErrorState } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { Button } from '@/components/ui/button'
import { formatBytes } from '@/lib/bytes'
import { absoluteTime } from '@/lib/time'
import { t } from '@/i18n'
import { ta } from '@/i18n/admin'
import { CARD_EDGE } from '@/lib/density'
import { ts } from '@/i18n/storage'
import { tss } from '@/i18n/systemStatus'
import { PeriodicWorkCard, WorkAttention, WorkQueues } from './SystemWork'

// What the site's terms and contact address lack (docs/api.md, "Reports and content rules"), each with the way to the
// setting that fixes it.
const LEGAL_SETTING: Record<LegalNotice, string> = {
  contact_missing: 'legal.contact',
  terms_missing: 'legal.termsUrl',
  version_missing: 'legal.version',
}

function LegalWarnings({ legal }: { legal: LegalStatus }) {
  const st = ta.status.legal
  if (legal.notices.length === 0) return null
  const why = [legal.registrationOpen ? st.registrationOpen : '', legal.publicSpaces ? st.publicSpaces : '']
    .filter(Boolean)
    .join(st.and)
  return (
    <ul className="grid gap-2" data-slot="legal-warnings">
      {legal.notices.map((n) => (
        <li
          key={n}
          data-notice={n}
          className={`flex min-w-0 items-start gap-2 rounded-lg border border-danger/40 bg-danger-soft p-3 text-sm ${CARD_EDGE}`}
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-danger-text" aria-hidden="true" />
          <div className="min-w-0 break-words">
            <p>{st[n](why)}</p>
            <Link
              to={`${adminPath('settings', groupOfKey(LEGAL_SETTING[n]))}?category=legal`}
              className="underline underline-offset-4 touch-hit-y"
            >
              {st.change}
            </Link>
          </div>
        </li>
      ))}
    </ul>
  )
}

// The system's status: what needs a look, the queues, the work the server does by itself (read again while the page is
// visible), and the server's own facts, which are counted once and again on request.
export function StatusPanel() {
  const work = useServerWork()
  return (
    <div className="grid min-w-0 gap-6" data-slot="system-status">
      {work.isPending ? (
        <SectionSkeleton />
      ) : work.data ? (
        <>
          {/* What was read last stays, and is said to be old: nothing on it may pass for how things are now. */}
          {work.isError && (
            <ErrorState
              error={work.error}
              message={tss.stale(absoluteTime(work.data.at))}
              onRetry={() => void work.refetch()}
            />
          )}
          <WorkAttention work={work.data} />
          <WorkQueues work={work.data} />
          <PeriodicWorkCard work={work.data} />
        </>
      ) : work.isError ? (
        <ErrorState error={work.error} message={tss.loadFailed} onRetry={() => void work.refetch()} />
      ) : null}
      <ServerFacts memory={work.data?.memory} />
    </div>
  )
}

// What the server says about itself (GET /api/admin/status).
function ServerFacts({ memory }: { memory?: { used: number; budget: number } }) {
  const status = useAdminStatus()
  if (status.isPending) return <SectionSkeleton />
  if (status.isError)
    return (
      <ErrorState
        error={status.error}
        message={t.fmt.labeled(ta.status.loadFailed, status.error.message)}
        onRetry={() => void status.refetch()}
      />
    )
  const s = status.data
  const st = ta.status
  const uptime = Math.max(0, s.uptimeSeconds)
  const rows: [string, string, string?][] = [
    [st.version, s.version],
    [st.started, absoluteTime(s.startedAt)],
    [
      st.uptime,
      st.duration(Math.floor(uptime / 86_400), Math.floor((uptime % 86_400) / 3600), Math.floor((uptime % 3600) / 60)),
    ],
    [st.database, s.database],
    [st.spaces, String(s.spaces)],
    [st.users, String(s.users)],
    [st.openSpaces, String(s.openSpaces), st.openSpacesHelp],
    ...(memory
      ? [
          [
            tss.server.memory,
            memory.budget > 0
              ? tss.server.memoryOf(formatBytes(memory.used), formatBytes(memory.budget))
              : formatBytes(memory.used),
          ] as [string, string],
        ]
      : []),
    [st.disk, s.diskFreeBytes === undefined ? st.unknown : formatBytes(s.diskFreeBytes)],
    [st.goVersion, s.goVersion],
    [
      ts.status.spaces,
      ts.status.spacesValue(
        s.storage.spaces.local,
        s.storage.spaces.full,
        s.storage.spaces.partial,
        s.storage.spaces.evicted,
        s.storage.spaces.archived,
        s.storage.spaces.restoring,
      ),
    ],
    [ts.status.clones, formatBytes(s.storage.cloneBytes)],
    [ts.status.indexes, formatBytes(s.storage.indexBytes)],
    [
      ts.status.assetCache,
      ts.status.assetCacheValue(
        formatBytes(s.storage.assetCacheBytes),
        s.storage.assetsBudget === null ? ts.status.noBudget : formatBytes(s.storage.assetsBudget),
      ),
    ],
    [ts.status.budget, s.storage.siteBudget === null ? ts.status.noBudget : formatBytes(s.storage.siteBudget)],
    [ts.status.restoresWaiting, String(s.storage.restoresWaiting)],
    [ts.status.remotes, ts.status.remotesValue(s.storage.remotes.inGrace, s.storage.remotes.overdue)],
  ]
  return (
    <SettingsSection title={tss.server.title} id="status-heading">
      <LegalWarnings legal={s.legal} />
      <dl className="divide-y divide-border/60 rounded-lg border" aria-labelledby="status-heading">
        {rows.map(([name, value, help]) => (
          <div
            key={name}
            className={`flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 px-3 py-2.5 ${CARD_EDGE}`}
          >
            <dt className="text-sm">
              {name}
              {help && <span className="ml-2 text-xs text-muted-foreground">{help}</span>}
            </dt>
            <dd className="text-sm font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          busy={status.isFetching && st.refresh}
          onClick={() => void status.refetch()}
        >
          <RefreshCw />
          {st.refresh}
        </Button>
      </div>
    </SettingsSection>
  )
}
