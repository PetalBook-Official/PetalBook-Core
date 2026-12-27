import { useRef, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { useSpaces } from '@/api/hooks'
import type { DeviceStorage, DeviceStorageSpace } from '@/api/types'
import { RemoveSpaceDialog } from '@/components/layout/RemoveSpaceDialog'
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
import { Button } from '@/components/ui/button'
import { Reveal, Rows, Swap } from '@/components/ui/motion'
import { SkeletonInline } from '@/components/ui/skeleton-inline'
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
  removeAttachments,
  spaceSize,
  storageHere,
  storageLocal,
  total,
  type Amount,
  type Kind,
} from '@/lib/deviceStorage'
import { clearPages, MOST_BYTES, MOST_DAYS, sizeOfPages } from '@/lib/lastAnswers'
import { inLocalPlace, shellIdentity } from '@/lib/shell'
import { SettingsRow, SettingsSection } from './SettingsParts'
import { SpaceDialog } from './storage/SpaceDialog'
import { SizeText, SpaceList, type SpaceRow } from './storage/SpaceList'

// What the app takes on this device, and what of it can be fetched again and may go (docs/design/apps.md §9.5).

const LABELS: Record<Kind['id'], () => string> = {
  spaces: () => tds.spaces,
  attachments: () => tds.attachments,
  opened: () => tds.opened,
  onlyHere: () => tds.onlyHere,
  local: () => tds.local,
  pages: () => tds.pages,
  localAttachments: () => tds.localAttachments,
  versions: () => tds.versions,
}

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
  const copies = useQuery({
    queryKey: ['deviceStorage', 'copies'],
    queryFn: () => readCopies().then(() => true),
    enabled: !local,
    gcTime: 0,
  })
  const pending = (q: UseQueryResult<unknown>) => q.isLoading
  if (pending(here) || pending(beside) || pending(opened) || pending(copies)) return waiting
  const data = here.data
  const kinds = local
    ? localKinds(data)
    : accountKinds(asksHere() ? data : null, opened.data?.bytes ?? 0, asksLocal() ? beside.data : null)
  return (
    <div data-slot="storage" className={`flex w-full min-w-0 flex-col ${SECTION_STACK}`}>
      <Summary total={total(kinds)} storage={data} kinds={kinds} />
      {!local && (
        <Free
          storage={data}
          pages={opened.data?.removable ?? 0}
          refetch={() => void Promise.all([here.refetch(), opened.refetch()])}
        />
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

function Summary({ total: sum, storage, kinds }: { total: Amount; storage: DeviceStorage | undefined; kinds: Kind[] }) {
  const number = typeof sum.size === 'number' ? formatBytes(sum.size) : ''
  const words = sum.partial ? tds.atLeast(number) : number
  // (No time of the numbers: it is that of the oldest, and a space nobody wrote to is not measured again.)
  const measuring = storage?.measuring ? tds.measuring : '\u00a0'
  return (
    <div className="flex flex-col gap-3">
      <div data-slot="storage-total">
        <p className="text-2xl/8 font-semibold tabular-nums">
          {sum.size === 'waiting' ? (
            <SkeletonInline className="inline-block w-28">&nbsp;</SkeletonInline>
          ) : (
            <Swap on={words}>{words}</Swap>
          )}
        </p>
        <p className="text-sm text-muted-foreground">{tds.used}</p>
        {/* Its room is kept: nothing below moves when it comes or goes. */}
        <p data-slot="storage-measuring" className="text-xs text-muted-foreground">
          <Swap on={measuring}>{measuring}</Swap>
        </p>
      </div>
      <Rows as="ul" className="flex flex-col empty:hidden">
        {kinds.map((k) => (
          <li key={k.id} data-kind={k.id} className="flex min-h-9 items-center gap-3 py-1">
            <span className="min-w-0 flex-1 text-sm break-words">{LABELS[k.id]()}</span>
            <SizeText size={k.size} />
          </li>
        ))}
      </Rows>
    </div>
  )
}

interface Asking {
  id: 'attachments' | 'pages'
  title: string
  text: string
}

// What can be fetched again.
function Free({ storage, pages, refetch }: { storage: DeviceStorage | undefined; pages: number; refetch: () => void }) {
  const [asking, setAsking] = useState<Asking | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const attachments = storage?.attachments
  const removable = attachments?.removable ?? 0
  const ask = (what: Asking) => {
    setAsking(what)
    setOpen(true)
  }
  const remove = async () => {
    setBusy(true)
    try {
      const freed = asking!.id === 'attachments' ? (await removeAttachments()).freed : await clearPages()
      if (freed === null) throw new Error('not known')
      toast.success(tds.freed(formatBytes(freed)))
    } catch {
      toast.error(tds.failed)
    }
    setBusy(false)
    setOpen(false)
    refetch()
  }
  return (
    <>
      <Reveal open={removable > 0 || pages > 0}>
        <SettingsSection title={tds.free}>
          <div className="flex flex-col">
            <Reveal open={removable > 0}>
              <div data-slot="free-attachments">
                <SettingsRow
                  inline
                  title={tds.attachments}
                  help={tds.attachmentsLimit(formatBytes(attachments?.limit ?? 0))}
                >
                  <Button
                    variant="outline"
                    aria-haspopup="dialog"
                    onClick={() =>
                      ask({
                        id: 'attachments',
                        title: tds.attachmentsTitle,
                        text: tds.attachmentsText(formatBytes(removable)),
                      })
                    }
                  >
                    {tds.remove}
                  </Button>
                </SettingsRow>
              </div>
            </Reveal>
            <Reveal open={pages > 0}>
              <div data-slot="free-pages">
                <SettingsRow inline title={tds.opened} help={tds.openedLimit(formatBytes(MOST_BYTES), MOST_DAYS)}>
                  <Button
                    variant="outline"
                    aria-haspopup="dialog"
                    onClick={() => ask({ id: 'pages', title: tds.openedTitle, text: tds.openedText })}
                  >
                    {tds.remove}
                  </Button>
                </SettingsRow>
              </div>
            </Reveal>
          </div>
        </SettingsSection>
      </Reveal>
      <AlertDialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{asking?.title}</AlertDialogTitle>
            <AlertDialogDescription>{asking?.text}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tds.cancel}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" busy={busy && tds.remove} onClick={() => void remove()}>
              {tds.remove}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

const byId = (storage: DeviceStorage | undefined): Map<string, DeviceStorageSpace> =>
  new Map(storage?.spaces.map((s) => [s.space, s]))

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
    note: c.unsent > 0 ? tds.notSent(c.unsent) : undefined,
  }))
  const removed = () => {
    void qc.invalidateQueries({ queryKey: ['deviceStorage'] })
    refetch()
  }
  return (
    <Reveal open={rows.length > 0}>
      <SettingsSection title={tds.spaces} description={tds.spacesHelp}>
        <SpaceList
          rows={rows}
          title={tds.spaces}
          help={tds.spacesHelp}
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
    return space ? [{ id: space.id, name: space.name, icon: space.icon, size: spaceSize(x, storage!.measuring) }] : []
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
