import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router'
import { useSpaces } from '@/api/hooks'
import type { DeviceStorage, DeviceStorageSpace } from '@/api/types'
import { RemoveSpaceDialog } from '@/components/layout/RemoveSpaceDialog'
import { Reveal, Rows, useOpening } from '@/components/ui/motion'
import { Segmented } from '@/components/ui/segmented'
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
import { keepSizes, lastSizes } from '@/lib/lastSizes'
import { keepFilesBy, sizeOfFiles } from '@/lib/openedFiles'
import { inLocalPlace, shellIdentity } from '@/lib/shell'
import { CLOUD, STORAGE_PART } from './sections'
import { SettingsSection } from './SettingsParts'
import { AutoSections } from './storage/AutoSections'
import { CacheSection } from './storage/CacheSection'
import { CloudPart } from './storage/CloudPart'
import { Head, Total } from './storage/Head'
import { KindRow } from './storage/KindRow'
import { useOthersRow } from './storage/OthersRow'
import { ATTACHMENTS, HUES, ONLY_HERE, PAGES } from './storage/kinds'
import { Ring } from './storage/Ring'
import { SpaceDialog } from './storage/SpaceDialog'
import { SpaceList, type SpaceRow } from './storage/SpaceList'

// Two parts: what the app takes on this device, and what of it can be fetched again and may go; and what the person's
// spaces take on the server (docs/design/apps.md §9.5). An app with an account has both, a local place the first alone and
// a browser the second alone.

/** `device`, `cloud`: which of the two there are. */
export default function StoragePanel({ device, cloud }: { device: boolean; cloud: boolean }) {
  const { search, state } = useLocation()
  const navigate = useNavigate()
  const query = new URLSearchParams(search)
  const part = cloud && (!device || query.get(STORAGE_PART) === CLOUD) ? CLOUD : 'device'
  const shown = useOpening<HTMLDivElement>(part)
  const choose = (to: string) => {
    if (to === CLOUD) query.set(STORAGE_PART, CLOUD)
    else query.delete(STORAGE_PART)
    // In the entry of the settings, as a move between two sections is: one step back leaves them.
    void navigate({ search: query.toString() }, { replace: true, state })
  }
  return (
    <div className="flex w-full min-w-0 flex-col gap-6">
      {device && cloud && (
        <Segmented
          label={tds.parts}
          value={part}
          options={[
            { value: 'device', label: tds.thisDevice },
            { value: CLOUD, label: tds.cloudPart },
          ]}
          onChange={choose}
        />
      )}
      <div ref={shown}>{part === CLOUD ? <CloudPart key={CLOUD} /> : <DevicePart key="device" />}</div>
    </div>
  )
}

interface Sizes<T> {
  // What was said last, in this start or an earlier one, until it is said anew.
  data: T | undefined
  // Nothing is known yet, and it may still be said.
  waiting: boolean
  // Said since the page was opened.
  fresh: boolean
  refetch: () => void
}
// Something that is measured on the device. It holds up nothing: the page is drawn with what was said last, or without it,
// while it is asked. An engine that measures is asked again, and only while the page is seen.
function useSizes<T>(what: string, ask: (signal: AbortSignal) => Promise<T>, enabled = true): Sizes<T> {
  // How many answers said that something is being measured, since one that did not.
  const answers = useRef(0)
  const isMeasuring = (got: T | undefined) => !!(got as DeviceStorage | null | undefined)?.measuring
  const q = useQuery<{ got?: T }>({
    queryKey: ['deviceStorage', what],
    queryFn: async ({ signal }) => {
      const got = await ask(signal)
      answers.current = isMeasuring(got) ? answers.current + 1 : 0
      keepSizes(what, got)
      return { got }
    },
    enabled,
    // (An answer that is there from the start: the page does not wait for the first one, ui/page-gate.)
    initialData: () => ({ got: lastSizes<T>(what) }),
    initialDataUpdatedAt: 0,
    gcTime: Infinity,
    refetchOnMount: 'always',
    refetchInterval: (q) =>
      isMeasuring(q.state.data?.got)
        ? measuringWaits[Math.max(0, Math.min(answers.current, measuringWaits.length) - 1)]
        : false,
  })
  return {
    data: q.data.got,
    waiting: enabled && q.data.got === undefined && !q.isError,
    fresh: q.dataUpdatedAt > 0,
    refetch: () => void q.refetch(),
  }
}

function DevicePart() {
  const local = inLocalPlace()
  const here = useSizes('here', storageHere, asksHere())
  const beside = useSizes('local', storageLocal, asksLocal())
  const opened = useSizes('pages', sizeOfPages)
  const files = useSizes('files', sizeOfFiles, !local)
  // The files the web keeps follow what the engine says was chosen; what goes by it is counted out then.
  const rule = here.fresh ? here.data?.attachments : undefined
  const { limit, keepDays, bytes } = rule ?? {}
  const recount = files.refetch
  const counting = useRef(recount)
  useEffect(() => void (counting.current = recount))
  useEffect(() => {
    if (local || limit === undefined || bytes === undefined) return
    keepFilesBy({ limit, keepDays, bytes }).then(
      (freed) => freed > 0 && counting.current(),
      () => undefined,
    )
  }, [local, limit, keepDays, bytes])
  // The list of the kept spaces is there already (lib/deviceCopies), and is read once more.
  useEffect(() => {
    if (!local) void readCopies()
  }, [local])
  const [unticked, setUnticked] = useState<ReadonlySet<Kind['id']>>(new Set())
  const data = here.data
  const refetch = () => [here, opened, files].forEach((x) => x.refetch())
  const others = useOthersRow(local ? undefined : (data ?? undefined), refetch)
  const kinds = local
    ? localKinds(here.waiting ? 'waiting' : data)
    : accountKinds(
        here.waiting ? 'waiting' : asksHere() ? data : null,
        opened.data?.bytes ?? 0,
        beside.waiting ? 'waiting' : asksLocal() ? beside.data : null,
        files.data,
        others.amount,
      )
  // An unticked one leaves the ring and the total.
  const counts = kinds.filter((k) => !unticked.has(k.id))
  const sum = total(counts)
  const whole = typeof sum.size === 'number' ? sum.size : 0
  const cache = local ? [] : kinds.filter((k) => isCache(k.id))
  const kept = local ? kinds : kinds.filter((k) => !isCache(k.id) && k.id !== 'others')
  const left = kinds.find((k) => k.id === 'others')
  const tick = (id: Kind['id'], on: boolean) =>
    setUnticked((was) => new Set(on ? [...was].filter((x) => x !== id) : [...was, id]))
  return (
    <div data-slot="storage" className={`@container flex w-full min-w-0 flex-col ${SECTION_STACK}`}>
      <Head {...summary(sum, total(kinds), here.waiting, data, counts)}>
        <Reveal open={cache.length > 0}>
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
        {/* With nothing to clear the rest is all there is to say beside the ring. */}
        <Reveal open={cache.length === 0 && kept.length > 0}>
          <Kinds kinds={kept} total={whole} />
        </Reveal>
      </Head>
      <Reveal open={cache.length > 0 && kept.length > 0}>
        <SettingsSection title={tds.keptHere}>
          <Kinds kinds={kept} total={whole} />
        </SettingsSection>
      </Reveal>
      <Reveal open={left !== undefined}>
        {left && (
          <SettingsSection title={tds.others.section}>
            <div className="flex flex-col gap-3">
              <ul>
                <KindRow kind={left} total={whole} note={others.note} />
              </ul>
              {others.button}
            </div>
          </SettingsSection>
        )}
      </Reveal>
      {!local && data?.attachments?.keepDays !== undefined && (
        <AutoSections attachments={data.attachments} onPages={opened.refetch} />
      )}
      {local ? (
        <LocalSpaces storage={data} refetch={here.refetch} />
      ) : (
        <KeptSpaces waiting={here.waiting} storage={data} refetch={here.refetch} />
      )}
      {others.dialog}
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
function summary(sum: Amount, all: Amount, asking: boolean, storage: DeviceStorage | undefined, counts: Kind[]) {
  const waiting = sum.size === 'waiting'
  const device = typeof all.size === 'number' ? storage?.device : undefined
  const ours = typeof all.size === 'number' ? all.size : 0
  const pieces = counts.map((k) => ({
    id: k.id,
    color: HUES[k.id].color,
    size: typeof k.size === 'number' ? k.size : 0,
  }))
  return {
    ring: (
      <Ring pieces={pieces} turning={waiting}>
        {typeof sum.size === 'number' && (
          <Total text={formatBytes(sum.size)} over={sum.partial ? tds.atLeastOnly : undefined} />
        )}
      </Ring>
    ),
    says: asking || storage?.measuring ? tds.measuring : device ? tds.usesShare(share(ours, device.total)) : tds.used,
    under: device && device.total > 0 && (
      <>
        {/* PetalBook, the rest that is in use, and what is free. */}
        <div aria-hidden="true" data-slot="storage-device" className="flex h-1.5 w-full max-w-56 gap-px @lg:max-w-none">
          <span className="min-w-1 rounded-full bg-primary" style={{ flexGrow: ours, flexBasis: 0 }} />
          <span
            className="rounded-full bg-muted-foreground/40"
            style={{ flexGrow: Math.max(0, device.total - device.free - ours), flexBasis: 0 }}
          />
          <span className="rounded-full bg-muted" style={{ flexGrow: device.free, flexBasis: 0 }} />
        </div>
        <p data-slot="storage-free" className="text-xs text-muted-foreground tabular-nums">
          {tds.deviceFree(formatBytes(device.free), formatBytes(device.total))}
        </p>
      </>
    ),
  }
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

function KeptSpaces({
  waiting,
  storage,
  refetch,
}: {
  waiting: boolean
  storage: DeviceStorage | undefined
  refetch: () => void
}) {
  const { copies } = useCopies()
  const spaces = useSpaces().data?.spaces
  const qc = useQueryClient()
  const sizes = byId(storage)
  const rows: SpaceRow[] = copies.map((c) => ({
    id: c.space,
    name: c.name,
    icon: spaces?.find((s) => s.id === c.space)?.icon,
    size: storage ? spaceSize(sizes.get(c.space), storage.measuring) : waiting ? 'waiting' : 'unavailable',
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
