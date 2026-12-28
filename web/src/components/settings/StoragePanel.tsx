import { useRef, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router'
import { useSpaces } from '@/api/hooks'
import type { DeviceStorage, DeviceStorageSpace } from '@/api/types'
import { RemoveSpaceDialog } from '@/components/layout/RemoveSpaceDialog'
import { Reveal, Rows, Swap } from '@/components/ui/motion'
import { useCopies } from '@/hooks/use-copies'
import { tds } from '@/i18n/deviceStorage'
import { formatBytes } from '@/lib/bytes'
import { SECTION_STACK } from '@/lib/density'
import { readCopies } from '@/lib/deviceCopies'
import {
  accountKinds,
  asksHere,
  asksLocal,
  counted,
  localKinds,
  measuringWaits,
  isCache,
  spaceSize,
  storageHere,
  storageLocal,
  total,
  type Amount,
  type Kind,
} from '@/lib/deviceStorage'
import { sizeOfPages } from '@/lib/lastAnswers'
import { keepFilesBy, sizeOfFiles } from '@/lib/openedFiles'
import { inLocalPlace, shellIdentity } from '@/lib/shell'
import { SettingsSection } from './SettingsParts'
import { AutoSections } from './storage/AutoSections'
import { CacheSection } from './storage/CacheSection'
import { KindRow } from './storage/KindRow'
import { ATTACHMENTS, HUES, ONLY_HERE, PAGES } from './storage/kinds'
import { Ring } from './storage/Ring'
import { SpaceDialog } from './storage/SpaceDialog'
import { SpaceList, type SpaceRow } from './storage/SpaceList'

// What the app takes on this device, and what of it can be fetched again and may go (docs/design/apps.md §9.5).

// An engine's sizes, asked again while it measures, and only while the page is seen.
function useSizes<T extends DeviceStorage | null>(
  key: string,
  ask: (signal: AbortSignal) => Promise<T>,
  enabled: boolean,
): UseQueryResult<T> {
  // How many answers said that something is being measured, since one that did not.
  const answers = useRef(0)
  return useQuery({
    queryKey: ['deviceStorage', key],
    queryFn: async ({ signal }) => {
      const got = await ask(signal)
      answers.current = got?.measuring ? answers.current + 1 : 0
      return got
    },
    enabled,
    // Asked anew each time the page is opened.
    gcTime: 0,
    refetchInterval: (q) =>
      q.state.data?.measuring ? measuringWaits[Math.min(answers.current, measuringWaits.length) - 1] : false,
  })
}

export default function StoragePanel({ waiting }: { waiting: ReactNode }) {
  const local = inLocalPlace()
  const here = useSizes('here', storageHere, asksHere())
  const beside = useSizes('local', storageLocal, asksLocal())
  const opened = useQuery({ queryKey: ['deviceStorage', 'pages'], queryFn: sizeOfPages, gcTime: 0 })
  // The files the web keeps follow what the engine says was chosen, which is there first.
  const rule = here.data?.attachments
  const files = useQuery({
    queryKey: ['deviceStorage', 'files', rule?.limit, rule?.keepDays],
    queryFn: async () => {
      if (rule?.keepDays !== undefined) await keepFilesBy(rule).catch(() => 0)
      return sizeOfFiles()
    },
    enabled: !local && !here.isLoading,
    gcTime: 0,
    placeholderData: (was) => was,
  })
  const copies = useQuery({
    queryKey: ['deviceStorage', 'copies'],
    queryFn: () => readCopies().then(() => true),
    enabled: !local,
    gcTime: 0,
  })
  const [unticked, setUnticked] = useState<ReadonlySet<Kind['id']>>(new Set())
  const pending = (q: UseQueryResult<unknown>) => q.isLoading
  if (pending(here) || pending(beside) || pending(opened) || pending(files) || pending(copies)) return waiting
  const data = here.data
  const kinds = local
    ? localKinds(data)
    : accountKinds(asksHere() ? data : null, opened.data?.bytes ?? 0, asksLocal() ? beside.data : null, files.data)
  // An unticked one leaves the ring and the total.
  const counts = kinds.filter((k) => !unticked.has(k.id))
  const sum = total(counts)
  const whole = typeof sum.size === 'number' ? sum.size : 0
  const cache = local ? [] : kinds.filter((k) => isCache(k.id))
  const kept = local ? kinds : kinds.filter((k) => !isCache(k.id))
  const refetch = () => void Promise.all([here.refetch(), opened.refetch(), files.refetch()])
  const tick = (id: Kind['id'], on: boolean) =>
    setUnticked((was) => new Set(on ? [...was].filter((x) => x !== id) : [...was, id]))
  return (
    <div data-slot="storage" className={`@container flex w-full min-w-0 flex-col ${SECTION_STACK}`}>
      <div className="flex flex-col gap-6 @xl:flex-row @xl:items-start">
        <Summary sum={sum} all={total(kinds)} storage={data} counts={counts} />
        <Reveal open={cache.length > 0} className="min-w-0 flex-1 self-stretch">
          <CacheSection
            kinds={cache}
            total={whole}
            unticked={unticked}
            onTick={tick}
            removable={{
              attachments: (data?.attachments?.removable ?? 0) + (files.data ?? 0),
              opened: opened.data?.removable ?? 0,
            }}
            onCleared={refetch}
          />
        </Reveal>
      </div>
      <Reveal open={kept.length > 0}>
        {local ? (
          <Kinds kinds={kept} total={whole} />
        ) : (
          <SettingsSection title={tds.keptHere}>
            <Kinds kinds={kept} total={whole} />
          </SettingsSection>
        )}
      </Reveal>
      {!local && data?.attachments?.keepDays !== undefined && (
        <AutoSections attachments={data.attachments} onPages={() => void opened.refetch()} />
      )}
      {local ? (
        <LocalSpaces storage={data} refetch={() => void here.refetch()} />
      ) : (
        <KeptSpaces storage={data} refetch={() => void here.refetch()} />
      )}
      <div className="flex flex-col gap-1 text-xs text-muted-foreground">
        <p>{tds.notCounted}</p>
        {local && <p>{tds.otherPlace}</p>}
        {local && shellIdentity()?.platform === 'desktop' && <p>{tds.removedNotCounted}</p>}
        {!local && shellIdentity()?.platform === 'desktop' && <p>{tds.localNotCounted}</p>}
      </div>
    </div>
  )
}

function Kinds({ kinds, total: whole }: { kinds: Kind[]; total: number }) {
  return (
    <Rows as="ul" className="flex flex-col empty:hidden">
      {kinds.map((k) => (
        <KindRow key={k.id} kind={k} total={whole} />
      ))}
    </Rows>
  )
}

const share = (ours: number, all: number) => {
  const n = (ours / all) * 100
  return n < 0.1 ? tds.lessThan('0.1%') : `${n < 10 ? Number(n.toFixed(1)) : Math.round(n)}%`
}

// The ring with the total, and what the app takes of the device's storage. `sum`: of what is ticked; `all`: of all.
function Summary({
  sum,
  all,
  storage,
  counts,
}: {
  sum: Amount
  all: Amount
  storage: DeviceStorage | undefined
  counts: Kind[]
}) {
  const waiting = sum.size === 'waiting'
  const [number, unit] = typeof sum.size === 'number' ? formatBytes(sum.size).split(' ') : ['', '']
  const device = typeof all.size === 'number' ? storage?.device : undefined
  const ours = typeof all.size === 'number' ? all.size : 0
  const says = storage?.measuring ? tds.measuring : device ? tds.usesShare(share(ours, device.total)) : tds.used
  const pieces = counts.map((k) => ({
    id: k.id,
    color: HUES[k.id].color,
    size: typeof k.size === 'number' ? k.size : 0,
  }))
  return (
    <div className="flex flex-col items-center gap-3 @xl:w-60 @xl:shrink-0">
      <Ring pieces={pieces} turning={waiting}>
        {!waiting && (
          <div data-slot="storage-total" className="flex flex-col items-center">
            {sum.partial && <span className="text-xs text-muted-foreground">{tds.atLeastOnly}</span>}
            <span className="text-3xl/8 font-semibold tabular-nums">
              <Swap on={number}>{number}</Swap>
            </span>
            <span className="text-sm text-muted-foreground">{unit}</span>
          </div>
        )}
      </Ring>
      <p data-slot="storage-says" className="text-center text-sm text-balance text-muted-foreground">
        <Swap on={says}>{says}</Swap>
      </p>
      {device && device.total > 0 && (
        // PetalBook, the rest that is in use, and what is free.
        <div aria-hidden="true" data-slot="storage-device" className="flex h-1.5 w-full max-w-56 gap-px">
          <span className="min-w-1 rounded-full bg-primary" style={{ flexGrow: ours, flexBasis: 0 }} />
          <span
            className="rounded-full bg-muted-foreground/40"
            style={{ flexGrow: Math.max(0, device.total - device.free - ours), flexBasis: 0 }}
          />
          <span className="rounded-full bg-muted" style={{ flexGrow: device.free, flexBasis: 0 }} />
        </div>
      )}
    </div>
  )
}

const byId = (storage: DeviceStorage | undefined): Map<string, DeviceStorageSpace> =>
  new Map(storage?.spaces.map((s) => [s.space, s]))

// A space by what it is made of, in the colors of the kinds.
const partsOf = (x: DeviceStorageSpace | undefined) =>
  (
    [
      ['pages', PAGES.line, x?.bytes],
      ['attachments', ATTACHMENTS.line, x?.attachments],
      ['onlyHere', ONLY_HERE.line, (x?.onlyHere ?? 0) + (x?.versions ?? 0)],
    ] as const
  ).map(([id, color, bytes]) => ({ id, color, bytes: bytes ?? 0 }))

function KeptSpaces({ storage, refetch }: { storage: DeviceStorage | undefined; refetch: () => void }) {
  const { copies } = useCopies()
  const spaces = useSpaces().data?.spaces
  const qc = useQueryClient()
  const sizes = byId(storage)
  const rows: SpaceRow[] = copies.map((c) => ({
    id: c.space,
    name: c.name,
    icon: spaces?.find((s) => s.id === c.space)?.icon,
    size: storage ? spaceSize(sizes.get(c.space), storage.measuring) : 'unavailable',
    parts: partsOf(sizes.get(c.space)),
    note: c.unsent > 0 ? tds.notSent(c.unsent) : undefined,
  }))
  const removed = () => {
    void qc.invalidateQueries({ queryKey: ['deviceStorage'] })
    refetch()
  }
  return (
    <Reveal open={rows.length > 0}>
      <SettingsSection title={tds.localSpaces} description={tds.localSpacesHelp}>
        <SpaceList
          rows={rows}
          title={tds.localSpaces}
          help={tds.localSpacesHelp}
          dialog={(pressed, close) => (
            <SpaceDialog
              space={pressed}
              sizes={sizes}
              onClose={close}
              onRemoved={() => {
                close()
                removed()
              }}
            />
          )}
        />
      </SettingsSection>
    </Reveal>
  )
}

function LocalSpaces({ storage, refetch }: { storage: DeviceStorage | undefined; refetch: () => void }) {
  const spaces = useSpaces().data?.spaces
  const navigate = useNavigate()
  const { state } = useLocation()
  const sizes = byId(storage)
  // A folder the person chose is theirs, not the app's: it takes nothing of the app's.
  const rows: SpaceRow[] = (storage ? counted(storage) : []).flatMap((x) => {
    const space = spaces?.find((s) => s.id === x.space)
    if (!space) return []
    const size = spaceSize(x, storage!.measuring)
    return [{ id: space.id, name: space.name, icon: space.icon, size, parts: partsOf(x) }]
  })
  return (
    <Reveal open={rows.length > 0}>
      <SettingsSection title={tds.localSpaces} description={tds.localSpacesHelp}>
        <SpaceList
          rows={rows}
          title={tds.localSpaces}
          help={tds.localSpacesHelp}
          dialog={(pressed, close) => (
            <RemoveSpaceDialog
              space={(sizes.has(pressed ?? '') && spaces?.find((s) => s.id === pressed)) || null}
              onOpenChange={(open) => !open && close()}
              onRemoved={(gone) => {
                // The page under the settings was one of its own.
                const from = (state as { from?: string } | null)?.from
                if (from?.startsWith(`/s/${gone.id}`)) navigate('/', { replace: true })
                else refetch()
              }}
            />
          )}
        />
      </SettingsSection>
    </Reveal>
  )
}
