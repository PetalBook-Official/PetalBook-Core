import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { useAccountUsage, useAccountUsageSpaces, useSession, useSpaces } from '@/api/hooks'
import type { AccountUsage, UsageNotice, UsageSpace, UsageSpaces } from '@/api/types'
import { ErrorState } from '@/components/common'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Reveal, Rows, Swap } from '@/components/ui/motion'
import { tds } from '@/i18n/deviceStorage'
import { formatBytes } from '@/lib/bytes'
import { CARD_EDGE, SECTION_STACK } from '@/lib/density'
import { cloudKinds, type Size } from '@/lib/deviceStorage'
import { keepSizes, lastSizes } from '@/lib/lastSizes'
import { ROW_ONE } from '@/lib/listRow'
import { absoluteTime } from '@/lib/time'
import { spaceUrls } from '@/lib/urls'
import { formatUsed, share } from '@/lib/usage'
import { settingsPath } from '../sections'
import { SettingsSection } from '../SettingsParts'
import { useSettingsLink, type SettingsState } from '../useSettings'
import { Head, Total } from './Head'
import { KindRow } from './KindRow'
import { ATTACHMENTS, HUES, PAGES } from './kinds'
import { Ring } from './Ring'
import { SizeText, SpaceList, type SpaceRow } from './SpaceList'

// What the person's own spaces take on the server, of what they may take (docs/design/apps.md §9.5). The server measures
// in the background; nothing is deleted from here.

const c = tds.cloud
// From this part of a limit on, the sentence says that it is nearly reached.
const NEAR = 0.8

export function CloudPart() {
  const user = useSession().data?.user
  // The numbers are those of the place the person is in now: an organization, or their home.
  const at = `cloud:${user?.current ?? ''}`
  const usage = useAccountUsage(() => lastSizes<AccountUsage>(at))
  const u = usage.data
  useKeeping(at, usage)
  if (!u && usage.isError)
    return <ErrorState error={usage.error} message={c.loadFailed} onRetry={() => void usage.refetch()} />
  const measured = !!u?.measuredAt
  const kinds = u && measured ? cloudKinds(u.bytes) : []
  const org = user?.tenants?.find((x) => x.id === user.current)
  const place = org ? c.inOrg(org.name) : user?.tenants?.length ? c.inHome : null
  return (
    <div data-slot="storage" data-part="cloud" className={`@container flex w-full min-w-0 flex-col ${SECTION_STACK}`}>
      <Reveal open={!!u?.notices.length}>{u && <Notices notices={u.notices} />}</Reveal>
      <Head
        ring={
          <Ring
            pieces={kinds.map((k) => ({
              id: k.id,
              color: HUES[k.id].color,
              size: k.size as number,
              rest: k.id === 'free',
            }))}
            turning={!u}
          >
            {u && measured && <Total text={formatBytes(u.bytes.used)} />}
            {u && !measured && <span className="text-sm text-muted-foreground">{c.notMeasured}</span>}
          </Ring>
        }
        {...(u ? sentence(u) : { says: c.loading })}
      >
        {u && (
          <div className="flex flex-col gap-1">
            {measured && (
              <Rows as="ul" className="flex flex-col">
                {kinds.map((k) => (
                  <KindRow
                    key={k.id}
                    kind={k}
                    total={u.bytes.limit === null ? u.bytes.used : Math.max(u.bytes.limit, u.bytes.used)}
                  />
                ))}
              </Rows>
            )}
            <Counts usage={u} />
          </div>
        )}
      </Head>
      <CloudSpaces at={`${at}:spaces`} />
      {u && (
        <div className="flex flex-col gap-1 text-xs text-muted-foreground">
          {place && <p data-slot="storage-place">{place}</p>}
          <p data-slot="storage-measured">
            {u.measuredAt ? c.measuredAt(absoluteTime(u.measuredAt)) : c.measuredNever}
          </p>
        </div>
      )}
    </div>
  )
}

// An app keeps what the server said last, for the next opening.
function useKeeping(what: string, { data, dataUpdatedAt }: { data: unknown; dataUpdatedAt: number }) {
  useEffect(() => {
    if (data !== undefined && dataUpdatedAt > 0) keepSizes(what, data)
  }, [what, data, dataUpdatedAt])
}

function sentence({ bytes: { used, limit } }: AccountUsage): { says: string; tone?: string } {
  if (limit === null) return { says: c.unlimited }
  const all = formatBytes(limit)
  if (used > limit) return { says: c.over(formatBytes(used - limit), all), tone: 'font-medium text-destructive' }
  const left = formatBytes(limit - used)
  if ((share(used, limit) ?? 0) >= NEAR) return { says: c.near(left, all), tone: 'font-medium text-warning-text' }
  return { says: c.left(left, all) }
}

// How many spaces and pages there are, of how many: no picture, they take nothing of the ring.
function Counts({ usage }: { usage: AccountUsage }) {
  const full = usage.spaces.limit !== null && usage.spaces.used >= usage.spaces.limit
  return (
    <ul className="flex flex-col">
      {(['spaces', 'pages'] as const).map((k) => {
        const { used, limit } = usage[k]
        const says = limit === null ? formatUsed(k, used) : c.count(formatUsed(k, used), formatUsed(k, limit))
        return (
          <li key={k} data-count={k} className="flex min-h-8 items-center gap-3 pl-8 text-sm text-muted-foreground">
            <span className="min-w-0 flex-1">
              {c.counts[k]}
              {k === 'spaces' && full && <span className="block text-xs">{c.spacesFull}</span>}
            </span>
            <span
              className={`shrink-0 tabular-nums ${limit !== null && used > limit ? 'font-medium text-destructive' : ''}`}
            >
              <Swap on={says}>{says}</Swap>
            </span>
          </li>
        )
      })}
    </ul>
  )
}

function Notices({ notices }: { notices: UsageNotice[] }) {
  return (
    <ul className="grid gap-2" role="status" data-slot="usage-notices">
      {notices.map((n) => {
        const org = n.scope === 'tenant'
        const kind = n.quota
        return (
          <li
            key={`${n.scope}-${n.quota}`}
            data-notice={`${n.scope}-${n.quota}`}
            className={`grid gap-1 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-sm break-words ${CARD_EDGE}`}
          >
            <span className="font-medium">
              {(org ? c.overOrg : c.overPerson)(c.quota[kind], formatUsed(kind, n.used), formatUsed(kind, n.limit))}
            </span>
            {/* Too many spaces or people stop only another one. */}
            {(kind === 'bytes' || kind === 'pages') && (
              <span className="text-muted-foreground">{org ? c.readOnlyOrg : c.readOnlyPerson}</span>
            )}
          </li>
        )
      })}
    </ul>
  )
}

const takesRoom = (x: UsageSpace) => x.location === 'server' || x.location === 'site'
const sizeOf = (x: UsageSpace): Size => x.bytes ?? 'waiting'
// Pages stored elsewhere take no room here, but attachments that stayed on the server do.
const noteOf = (x: UsageSpace): string | undefined => {
  if (takesRoom(x)) return x.bytes === null ? c.notMeasured : undefined
  if (x.location === 'own') return x.assets > 0 ? c.ownRepositoryAttachments : c.ownRepository
  return x.assets > 0 ? c.ownStorageAttachments : c.ownStorage
}

function CloudSpaces({ at }: { at: string }) {
  // An older server does not say them: null, and there is no list.
  const said = useAccountUsageSpaces(() => lastSizes<UsageSpaces | null>(at))
  const { data } = said
  useKeeping(at, said)
  const spaces = useSpaces().data?.spaces
  const items = data?.items ?? []
  const nameOf = (x: UsageSpace) => spaces?.find((s) => s.id === x.space)?.name ?? x.name
  const rows: SpaceRow[] = items.map((x) => ({
    id: x.space,
    name: nameOf(x),
    icon: spaces?.find((s) => s.id === x.space)?.icon,
    size: sizeOf(x),
    parts: [
      { id: 'content', color: PAGES.line, bytes: Math.max(0, (x.bytes ?? 0) - x.assets) },
      { id: 'cloudAttachments', color: ATTACHMENTS.line, bytes: x.assets },
    ],
    note: noteOf(x),
  }))
  const help = data?.more ? c.spacesMost(items.length.toLocaleString()) : c.spacesHelp
  return (
    <Reveal open={rows.length > 0}>
      <SettingsSection title={c.spaces} description={help}>
        <SpaceList
          rows={rows}
          title={c.spaces}
          help={help}
          dialog={(pressed, close) => {
            const x = items.find((i) => i.space === pressed)
            return (
              <CloudSpaceDialog
                space={x && { ...x, name: nameOf(x) }}
                // One that the person cannot open here has no way to it.
                opens={!!x && !!spaces?.some((s) => s.id === x.space)}
                onClose={close}
              />
            )
          }}
        />
      </SettingsSection>
    </Reveal>
  )
}

// One space: what it is made of, and the ways to it. What can be deleted is deleted there.
function CloudSpaceDialog({
  space,
  opens,
  onClose,
}: {
  space: UsageSpace | undefined
  opens: boolean
  onClose: () => void
}) {
  // The words stay while the dialog goes.
  const [last, setLast] = useState(space)
  if (space && space.space !== last?.space) setLast(space)
  const shown = space ?? last
  return (
    <Dialog open={!!space} onOpenChange={(open) => !open && onClose()}>
      {shown && <Body space={shown} opens={opens || !space} onClose={onClose} />}
    </Dialog>
  )
}

function Body({ space: x, opens, onClose }: { space: UsageSpace; opens: boolean; onClose: () => void }) {
  const location = useLocation()
  const inside = useSettingsLink()
  // The space's settings lie over this page as an entry of their own, so that one step back leads here again.
  const state: SettingsState = {
    ...inside.state,
    from: (location.state as SettingsState | null)?.from,
    steps: (inside.state.steps ?? 0) + 1,
    list: true,
    space: x.space,
  }
  const parts: [string, string, ReactNode][] = [
    ...(takesRoom(x)
      ? ([
          [
            'content',
            c.content,
            <SizeText key="s" size={x.bytes === null ? 'waiting' : Math.max(0, x.bytes - x.assets)} />,
          ],
          ['attachments', tds.localAttachments, <SizeText key="s" size={x.bytes === null ? 'waiting' : x.assets} />],
        ] as [string, string, ReactNode][])
      : x.assets > 0
        ? ([['attachments', tds.localAttachments, <SizeText key="s" size={x.assets} />]] as [
            string,
            string,
            ReactNode,
          ][])
        : []),
    ['pages', c.counts.pages, <span key="s">{x.pages.toLocaleString()}</span>],
  ]
  const note = noteOf(x)
  return (
    <DialogContent sheet className="grid-cols-[minmax(0,1fr)]" data-slot="storage-cloud-space">
      <DialogHeader className="pr-9">
        <DialogTitle className="leading-snug break-words">{x.name}</DialogTitle>
        {note && <DialogDescription className="break-words">{note}</DialogDescription>}
      </DialogHeader>
      <ul className="flex flex-col">
        {parts.map(([id, label, size]) => (
          <li key={id} data-part={id} className={`flex items-center gap-3 py-1 ${ROW_ONE}`}>
            <span className="min-w-0 flex-1">{label}</span>
            <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{size}</span>
          </li>
        ))}
      </ul>
      <DialogFooter>
        {opens ? (
          <>
            <Link
              to={settingsPath('general', x.space)}
              state={state}
              className={buttonVariants({ variant: 'outline' })}
              onClick={onClose}
            >
              {c.settings}
            </Link>
            <Link to={spaceUrls(x.space).home()} className={buttonVariants()}>
              {c.open}
            </Link>
          </>
        ) : (
          <Button type="button" variant="outline" onClick={onClose}>
            {tds.close}
          </Button>
        )}
      </DialogFooter>
    </DialogContent>
  )
}
