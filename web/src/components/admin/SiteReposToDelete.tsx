import { ExternalLink, RefreshCw } from 'lucide-react'
import type { SiteStorageToDelete } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { Spinner } from '@/components/common'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ListEnd, ListSearch, useLongList } from '@/components/ui/long-list'
import { Reveal } from '@/components/ui/motion'
import { tgd } from '@/i18n/guide'
import { tss } from '@/i18n/siteStorage'
import { tst } from '@/i18n/storageTarget'
import { CARD_EDGE } from '@/lib/density'
import { inShell } from '@/lib/shell'
import { absoluteTime } from '@/lib/time'

const w = tss.toDelete

type State = 'content' | 'changed' | 'emptied'
const stateOf = (r: SiteStorageToDelete): State =>
  r.reason === 'changed' ? 'changed' : r.emptiedAt ? 'emptied' : 'content'

// The reasons for which the repository may hold what somebody still needs: it is not to be deleted unseen.
const CONFIRM_FIRST = new Set<string>(['in_use', 'not_ours', 'other_space'])

// Those whose content may be there still first, then the ones that have waited longest.
const byNeed = (a: SiteStorageToDelete, b: SiteStorageToDelete) =>
  Number(stateOf(a) === 'emptied') - Number(stateOf(b) === 'emptied') ||
  Date.parse(a.since) - Date.parse(b.since) ||
  a.repository.localeCompare(b.repository)

// One that is due is looked at in the server's next round, whenever that is.
const nextLookOf = (r: SiteStorageToDelete) =>
  Date.parse(r.nextLook) > Date.now() ? absoluteTime(r.nextLook) : w.nextRound

const textOf = (r: SiteStorageToDelete) =>
  [r.repository, r.repositoryId, r.space, w.states[stateOf(r)], w.why[r.why] ?? ''].join(' ')

// Only a whole https address without a name or password in it is made a link, whatever the server held.
function isHttps(address: string): boolean {
  if (!/^https:\/\/[^/?#\s]\S*$/i.test(address)) return false
  try {
    const u = new URL(address)
    return u.protocol === 'https:' && u.username === '' && u.password === ''
  } catch {
    return false
  }
}

// The repositories of the site's organization that the server should have deleted and could not (docs/api.md,
// "Deleting"): an administrator deletes each on GitHub. The id is shown beside the name, which is as of the last look:
// another repository may have it by now. `check` is the target's own check, left out while there is no target.
export function SiteReposToDelete({
  items,
  check,
}: {
  items: SiteStorageToDelete[]
  check?: { run: () => void; pending: boolean; error: string }
}) {
  const list = useLongList([...items].sort(byNeed), textOf, { first: 10, step: 20 })
  return (
    <Reveal open={items.length > 0}>
      {items.length > 0 && (
        <SettingsSection
          title={w.title}
          description={w.intro}
          help={
            <div className="grid gap-2">
              {w.help.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </div>
          }
        >
          <p className="text-sm">{w.count(items.length, items.filter((r) => stateOf(r) === 'emptied').length)}</p>
          {(check || list.search) && (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {list.search && <ListSearch value={list.query} onChange={list.setQuery} label={w.search} />}
              {check && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={check.pending}
                  focusableWhenDisabled
                  onClick={check.run}
                >
                  {check.pending ? <Spinner /> : <RefreshCw aria-hidden="true" />}
                  {check.pending ? tst.checking : w.checkNow}
                </Button>
              )}
            </div>
          )}
          {check && <FormNotice>{check.error}</FormNotice>}
          <ul className="grid grid-cols-1 gap-3" data-slot="to-delete">
            {list.shown.map((r) => (
              <Repo key={`${r.target}:${r.repositoryId}`} r={r} />
            ))}
          </ul>
          <ListEnd none={list.none} next={list.next} onMore={list.showMore} />
        </SettingsSection>
      )}
    </Reveal>
  )
}

function Repo({ r }: { r: SiteStorageToDelete }) {
  const state = stateOf(r)
  const facts: [string, string][] = [
    [w.repositoryId, String(r.repositoryId)],
    ...(r.space ? [[w.space, r.space] as [string, string]] : []),
    [w.waiting, absoluteTime(r.since)],
    ...(r.emptiedAt ? [[w.emptiedAt, absoluteTime(r.emptiedAt)] as [string, string]] : []),
    [w.nextLook, nextLookOf(r)],
  ]
  return (
    <li
      className={`grid min-w-0 grid-cols-1 gap-2 rounded-md bg-muted/40 p-3 text-sm ${CARD_EDGE}`}
      data-repository={r.repositoryId}
      data-state={state}
    >
      <div className="grid min-w-0 gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 font-medium break-all">{r.repository}</span>
          <Badge variant={state === 'emptied' ? 'secondary' : 'warning'}>{w.states[state]}</Badge>
        </div>
        <p className="text-xs text-muted-foreground">{[w.roles[r.role], w.why[r.why]].filter(Boolean).join(' · ')}</p>
      </div>
      <div className="grid gap-1 break-words">
        <p>{CONFIRM_FIRST.has(r.reason) ? w.confirmFirst : w.byHand}</p>
        {(state !== 'emptied' || r.reason !== '') && <p>{w.reasons[r.reason] ?? w.reasons.other}</p>}
      </div>
      {/* A value goes under its name where there is no room beside it: a narrow screen with large text. */}
      <dl className="grid min-w-0 gap-y-0.5 text-xs text-muted-foreground">
        {facts.map(([name, value]) => (
          <div key={name} className="flex min-w-0 flex-wrap gap-x-3">
            <dt className="min-w-[min(8rem,100%)]">{name}</dt>
            <dd className="min-w-0 break-all tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {isHttps(r.url) ? (
        <div>
          <Button
            variant="outline"
            size="sm"
            className="h-auto min-h-7 max-w-full whitespace-normal pointer-coarse:h-auto pointer-coarse:min-h-9"
            nativeButton={false}
            render={<a href={r.url} target="_blank" rel="noopener noreferrer" />}
          >
            <ExternalLink aria-hidden="true" />
            {w.open}
            <span className="sr-only">
              {' '}
              {r.repository} {inShell() ? tgd.newTabInApp : tgd.newTab}
            </span>
          </Button>
        </div>
      ) : r.url ? (
        <div className="grid gap-1 text-xs text-muted-foreground">
          <p className="break-all" data-slot="plain-address">
            {r.url}
          </p>
          <p>{w.plainAddress}</p>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">{w.noAddress}</p>
      )}
    </li>
  )
}
