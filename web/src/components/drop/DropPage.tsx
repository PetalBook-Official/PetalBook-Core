import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react'
import { NARROW_COLUMN } from '@/components/layout/frames'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { FilePlus2, Plus, X } from 'lucide-react'
import { ApiError, onNextPerson } from '@/api/client'
import {
  useDropAdd,
  useDropDelete,
  useDropExpiry,
  useDropList,
  useDropLive,
  useDropPin,
  useDropToInbox,
  useDropUpload,
} from '@/api/drop'
import { useSession } from '@/api/hooks'
import type { DropExpiryDays } from '@/api/types'
import { ErrorState } from '@/components/common'
import { ListSkeleton } from '@/components/skeletons'
import { Skeleton } from '@/components/ui/skeleton'
import { PageHeading } from '@/components/layout/PageHeading'
import { BarTitle } from '@/components/layout/BarTitle'
import { PAGE_ICONS } from '@/lib/pageIcons'
import { TopBar } from '@/components/layout/TopBar'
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
import { useExitGhost } from '@/components/ui/exitGhost'
import { NativeSelect } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { formatBytes } from '@/lib/bytes'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { tdr } from '@/i18n/drop'
import { asLink, dragCarries, expiringNow, isShorter, pastedName } from './helpers'
import { DropRow, type RowActions } from './DropRow'
import { CARD_EDGE } from '@/lib/density'
import { patiently } from '@/lib/patiently'
import { Reveal, Rows } from '@/components/ui/motion'

const EXPIRY: { days: DropExpiryDays; label: () => string }[] = [
  { days: 1, label: () => tdr.expiry.d1 },
  { days: 7, label: () => tdr.expiry.d7 },
  { days: 30, label: () => tdr.expiry.d30 },
  { days: 0, label: () => tdr.expiry.never },
]
// While the live stream is not there the list asks again this often.
const POLL_MS = 20_000

// One file on its way: how much of it has gone, and what calls it off. `ctl` is also what a queued file (not started yet) is
// skipped by.
interface Sending {
  key: number
  name: string
  loaded: number
  total: number
  ctl: AbortController
}
// Every byte is out and the server is answering: it may have stored the item already, so it can no longer be called off.
const allSent = (s: Sending) => s.total > 0 && s.loaded >= s.total
const percent = (s: Sending) => (s.total > 0 ? Math.min(100, Math.floor((s.loaded / s.total) * 100)) : 0)

const messageOf = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : String(e))

// The drop area (docs/api.md, "Drop area"): the person's own place for a text, a link or a file to take to another device.
// Text and links are typed or pasted into the box (a link is told from a text by what it is); a picture or a file is pasted
// anywhere on the page, dragged in or chosen; each item has its own buttons. The page follows the server's live stream, so
// what one device adds shows on the others.
export default function DropPage() {
  const heading = useRef<HTMLHeadingElement>(null)
  useDocumentTitle(tdr.title)
  const session = useSession()
  const accounts = session.data?.mode === 'accounts' && !!session.data.user
  const live = useDropLive(accounts)
  const list = useDropList(accounts, live ? false : POLL_MS)
  const add = useDropAdd()
  const upload = useDropUpload()
  const pin = useDropPin()
  const del = useDropDelete()
  const expiry = useDropExpiry()
  const inbox = useDropToInbox()
  const navigate = useNavigate()

  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState<Sending[]>([])
  const [dragging, setDragging] = useState(false)
  const overlay = useExitGhost()
  // A shorter expiry that would, or with more of the list to load could, delete items now, waiting for the person's yes.
  const [asking, setAsking] = useState<{ days: DropExpiryDays; count: number; more: boolean } | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const depth = useRef(0)
  const seq = useRef(0)
  const chain = useRef<Promise<void>>(Promise.resolve())

  const items = useMemo(() => list.data?.pages.flatMap((p) => p.items) ?? [], [list.data])
  const first = list.data?.pages[0]
  const usage = first?.usage
  const expiryDays = first?.expiryDays ?? 7
  // What the next upload is judged by in the page, before the server judges it again.
  const maxFile = usage?.maxFileBytes ?? 0

  const changeExpiry = (days: DropExpiryDays) =>
    expiry.mutate(days, {
      onSuccess: () => toast.success(tdr.expiry.saved, { duration: 1200 }),
      onError: (err) => toast.error(messageOf(err)),
    })
  const chooseExpiry = (days: DropExpiryDays) => {
    const count = expiringNow(items, expiryDays, days, Date.now())
    // The server deletes what is past the time whether or not the page has loaded it.
    const more = list.hasNextPage
    if (count > 0 || (more && isShorter(expiryDays, days))) setAsking({ days, count, more })
    else changeExpiry(days)
  }

  const addText = useCallback(
    async (text: string) => {
      const link = asLink(text)
      try {
        await add.mutateAsync(link ? { kind: 'link', url: link } : { kind: 'text', text })
        toast.success(tdr.add.added, { duration: 1500 })
        return true
      } catch (e) {
        toast.error(messageOf(e))
        return false
      }
    },
    [add],
  )

  const sendFiles = useCallback(
    (files: File[]) => {
      for (const f of files) {
        const name = pastedName(f)
        if (maxFile > 0 && f.size > maxFile) {
          toast.error(tdr.tooLarge(name, formatBytes(f.size), formatBytes(maxFile)))
          continue
        }
        const key = ++seq.current
        const ctl = new AbortController()
        // What waits or is on its way is the person's who chose it, also when the page has been left.
        const forget = onNextPerson(() => ctl.abort())
        setSending((s) => [...s, { key, name, loaded: 0, total: f.size, ctl }])
        // One after the other: the server takes a few at once, and the order is the order they were given.
        chain.current = chain.current.then(async () => {
          // Called off while it waited its turn.
          if (ctl.signal.aborted) {
            forget()
            return void setSending((s) => s.filter((x) => x.key !== key))
          }
          try {
            await patiently(
              () =>
                upload.mutateAsync({
                  file: f,
                  name,
                  signal: ctl.signal,
                  // Only a change of the whole percent draws again, not every event of the browser.
                  onProgress: (loaded, total) =>
                    setSending((s) =>
                      s.map((x) => {
                        if (x.key !== key) return x
                        const next = { ...x, loaded, total }
                        return percent(next) === percent(x) && allSent(next) === allSent(x) ? x : next
                      }),
                    ),
                }),
              { signal: ctl.signal, tries: Infinity },
            )
          } catch (e) {
            // Calling it off is not a failure.
            if (!ctl.signal.aborted) toast.error(messageOf(e))
          } finally {
            forget()
            setSending((s) => s.filter((x) => x.key !== key))
          }
        })
      }
    },
    [upload, maxFile],
  )

  // Paste anywhere on the page: a picture or file is sent; a text that is not typed into a field is added at once. Pasted
  // into the box a text stays there, to be looked at and added.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null
      const inBox = target === box.current
      if (!inBox && target?.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) return
      const files = Array.from(e.clipboardData?.files ?? [])
      if (files.length > 0) {
        e.preventDefault()
        sendFiles(files)
        return
      }
      if (inBox) return
      const text = e.clipboardData?.getData('text/plain') ?? ''
      if (text.trim() !== '') {
        e.preventDefault()
        void addText(text)
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [addText, sendFiles])

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (draft.trim() === '') {
      toast.message(tdr.add.needText)
      box.current?.focus()
      return
    }
    if (await addText(draft)) setDraft('')
  }

  const onDragEnter = (e: DragEvent) => {
    if (!dragCarries(e.dataTransfer)) return
    e.preventDefault()
    depth.current++
    setDragging(true)
  }
  const onDragOver = (e: DragEvent) => {
    if (!dragCarries(e.dataTransfer)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }
  const onDragLeave = () => {
    depth.current = Math.max(0, depth.current - 1)
    if (depth.current === 0) setDragging(false)
  }
  const onDrop = (e: DragEvent) => {
    depth.current = 0
    setDragging(false)
    if (!dragCarries(e.dataTransfer)) return
    e.preventDefault()
    const files = Array.from(e.dataTransfer.files)
    if (files.length > 0) return sendFiles(files)
    const text =
      e.dataTransfer
        .getData('text/uri-list')
        .split('\n')
        .find((l) => l && !l.startsWith('#')) || e.dataTransfer.getData('text/plain')
    if (text.trim() !== '') void addText(text.trim())
  }

  const chosen = (e: ChangeEvent<HTMLInputElement>) => {
    sendFiles(Array.from(e.target.files ?? []))
    e.target.value = ''
  }

  const actions: RowActions = {
    busy: pin.isPending || del.isPending || inbox.isPending,
    running: pin.isPending
      ? `pin:${pin.variables.id}`
      : del.isPending
        ? `remove:${del.variables}`
        : inbox.isPending
          ? `inbox:${inbox.variables}`
          : '',
    pin: (id, pinned) => pin.mutate({ id, pinned }, { onError: (e) => toast.error(messageOf(e)) }),
    remove: (id) =>
      del.mutate(id, {
        onSuccess: () => toast.success(tdr.item.deleted, { duration: 1500 }),
        onError: (e) => toast.error(messageOf(e)),
      }),
    toInbox: (id) =>
      inbox.mutate(id, {
        onSuccess: (r) =>
          toast.success(tdr.item.movedToInbox, {
            action: { label: tdr.item.openPage, onClick: () => void navigate(`/s/${r.space}/p/${r.page}`) },
          }),
        onError: (e) => toast.error(messageOf(e)),
      }),
  }

  if (session.data && !accounts) return <NotFoundPage />

  const fill = usage && usage.maxBytes > 0 ? Math.min(100, Math.round((usage.bytes / usage.maxBytes) * 100)) : 0
  return (
    <div
      className="flex min-h-svh flex-col"
      data-slot="drop-page"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <TopBar ownBack>
        <BarTitle icon={PAGE_ICONS.drop} of={heading}>
          {tdr.title}
        </BarTitle>
      </TopBar>
      <main className={NARROW_COLUMN}>
        <PageHeading ref={heading}>{tdr.title}</PageHeading>
        <p className="mb-4 text-sm text-muted-foreground">{tdr.description}</p>

        <form onSubmit={(e) => void submit(e)} className="mb-4 space-y-2" aria-label={tdr.add.label}>
          <Textarea
            ref={box}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void submit()
              }
            }}
            rows={3}
            placeholder={tdr.add.placeholder}
            aria-label={tdr.add.label}
            // Its own least height on a touch screen too: it must not be lower with a word in it than with the hint.
            data-touch-free
            className="min-h-24 text-base md:text-sm"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" busy={add.isPending && tdr.add.button}>
              <Plus aria-hidden="true" />
              {tdr.add.button}
            </Button>
            <Button type="button" variant="outline" onClick={() => picker.current?.click()}>
              <FilePlus2 aria-hidden="true" />
              {tdr.add.files}
            </Button>
            <input
              ref={picker}
              type="file"
              multiple
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              data-slot="drop-file-input"
              onChange={chosen}
            />
          </div>
        </form>

        <div
          className={`mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-3 rounded-xl border bg-card p-3 ${CARD_EDGE}`}
          data-slot="drop-usage"
        >
          {/* It has its room while it is read. */}
          {usage ? (
            <div className="pb-fade min-w-[min(10rem,100%)] flex-1">
              <div className="mb-1 flex justify-between gap-2 text-xs text-muted-foreground">
                <span>{tdr.usage.label}</span>
                <span>{tdr.usage.of(formatBytes(usage.bytes), formatBytes(usage.maxBytes))}</span>
              </div>
              <div
                role="progressbar"
                aria-label={tdr.usage.label}
                aria-valuemin={0}
                aria-valuemax={usage.maxBytes}
                aria-valuenow={usage.bytes}
                className="h-2 overflow-hidden rounded-full bg-muted"
              >
                <div className={`h-full ${fill >= 90 ? 'bg-destructive' : 'bg-brand'}`} style={{ width: `${fill}%` }} />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{tdr.usage.count(usage.items, usage.maxItems)}</p>
            </div>
          ) : (
            <div
              aria-hidden="true"
              className="invisible min-w-[min(10rem,100%)] flex-1 text-xs"
              data-slot="drop-usage-room"
            >
              <div className="mb-1">{tdr.usage.label}</div>
              <div className="h-2" />
              <p className="mt-1">{tdr.usage.label}</p>
            </div>
          )}
          <label className="flex min-w-[min(10rem,100%)] flex-1 flex-col gap-1 text-xs text-muted-foreground sm:max-w-56">
            <span>{tdr.expiry.label}</span>
            <NativeSelect
              value={String(expiryDays)}
              disabled={!first || expiry.isPending}
              onChange={(e) => chooseExpiry(Number(e.target.value) as DropExpiryDays)}
            >
              {EXPIRY.map((o) => (
                <option key={o.days} value={o.days}>
                  {o.label()}
                </option>
              ))}
            </NativeSelect>
          </label>
          <p className="basis-full text-xs text-muted-foreground">{tdr.expiry.hint}</p>
        </div>

        <Reveal open={!live && accounts}>
          <p className="mb-3 text-xs text-muted-foreground">{tdr.stream.offline}</p>
        </Reveal>

        {list.isPending && accounts && <ListSkeleton toolbar={false} />}
        {list.isError && !list.data && (
          <ErrorState error={list.error} message={tdr.list.failed} onRetry={() => void list.refetch()} />
        )}
        <Rows className="space-y-2 empty:hidden" aria-label={tdr.list.label}>
          {sending.map((s) => (
            <li
              key={`sending-${s.key}`}
              data-sending={s.key}
              className="flex items-center gap-2 rounded-xl border border-dashed bg-card py-1 pl-3 pr-1 text-sm text-muted-foreground"
              aria-busy="true"
            >
              <FilePlus2 className="size-3.5 shrink-0" aria-hidden="true" data-slot="kind-icon" />
              <div className="min-w-0 flex-1 py-2">
                <div className="flex justify-between gap-2">
                  <span className="min-w-0 [overflow-wrap:anywhere]">{tdr.add.sending(s.name)}</span>
                  <span className="shrink-0 tabular-nums" data-slot="percent">
                    {allSent(s) ? tdr.add.processing : s.loaded > 0 && `${percent(s)}%`}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label={tdr.add.sending(s.name)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={s.loaded > 0 ? percent(s) : undefined}
                  className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"
                >
                  {s.loaded > 0 ? (
                    <div
                      className="h-full bg-brand transition-[width] duration-base ease-move"
                      style={{ width: `${percent(s)}%` }}
                    />
                  ) : (
                    // No share of it is known (yet, or ever, in the apps).
                    <Skeleton className="h-full rounded-full bg-brand/40 motion-reduce:animate-none" />
                  )}
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8 shrink-0"
                aria-label={tdr.add.cancel(s.name)}
                title={tdr.add.cancelTitle}
                disabled={allSent(s)}
                onClick={() => {
                  s.ctl.abort()
                  setSending((all) => all.filter((x) => x.key !== s.key))
                }}
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
          {items.map((it) => (
            <DropRow key={it.id} item={it} actions={actions} />
          ))}
        </Rows>
        {list.isSuccess && items.length === 0 && sending.length === 0 && (
          <div
            className={`pb-fade rounded-xl border px-4 py-10 text-center text-sm text-muted-foreground ${CARD_EDGE}`}
            data-slot="drop-empty"
          >
            {tdr.list.empty}
          </div>
        )}
        {list.hasNextPage && (
          <div className="mt-4 flex justify-center">
            <Button
              variant="outline"
              busy={list.isFetchingNextPage && tdr.list.loading}
              onClick={() => void list.fetchNextPage()}
            >
              {tdr.list.more}
            </Button>
          </div>
        )}
      </main>

      <AlertDialog open={asking !== null} onOpenChange={(o) => !o && setAsking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tdr.expiry.confirmTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {tdr.expiry.confirmBody(asking?.count ?? 0, asking?.more ?? false)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tdr.expiry.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (asking) changeExpiry(asking.days)
                setAsking(null)
              }}
            >
              {tdr.expiry.confirmAction}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {dragging && (
        <div
          ref={overlay}
          data-open=""
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-6 text-center text-base font-medium backdrop-blur-sm duration-fast data-closed:animate-out data-closed:fill-mode-forwards data-closed:fade-out-0 data-open:animate-in data-open:fade-in-0"
          data-slot="drop-overlay"
          aria-hidden="true"
        >
          <div className="rounded-2xl border-2 border-dashed border-brand px-8 py-10 text-brand">
            {tdr.add.dropHere}
          </div>
        </div>
      )}
    </div>
  )
}
