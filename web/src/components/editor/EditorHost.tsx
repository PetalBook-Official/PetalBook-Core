import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError, spaceApi } from '@/api/client'
import { connection } from '@/api/exchange'
import { usePlaceGone } from '@/lib/navPlaces'
import type { Page, PageDraft } from '@/api/types'
import {
  invalidateListings,
  pageReadAfter,
  pageReadMark,
  seenPageAt,
  useActiveSpace,
  usePage,
  useSeenPage,
  useSession,
  useSpacePermissions,
  useUrls,
} from '@/api/hooks'
import { docToMarkdown } from '@/markdown'
import { clearHeld, draftRef, draftRefFor, draftsToOpen, loadDraft } from '@/editor/draftStore'
import { hold, pageOf, settled } from '@/editor/pageLock'
import { waitForSaves } from '@/editor/saveController'
import { recoverDraft, serverDraftToCreateInput } from '@/editor/recoverDraft'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/common'
import { EditorSkeleton } from '@/components/skeletons'
import { Reveal } from '@/components/ui/motion'
import { useSliding } from '@/components/ui/slide'
import { EditorSession } from '@/components/editor/EditorSession'
import { knownPage, useKnownDocument, useKnownHead, type KnownDocument } from '@/components/editor/PageHead'
import { KeptBar, KeptPage, putBack, useLate, type KeptNote } from '@/components/editor/KeptPage'
import { KeptText } from '@/components/editor/KeptText'
import { StillBar } from '@/components/editor/StillBar'
import { makeUnderBar, UnderBar, UnderBarContext } from '@/components/editor/UnderBar'
import { useStillPage } from '@/components/editor/stillPage'
import { StillTap } from '@/components/editor/stillTap'
import { openedPage, unreadPage, type UnreadPage } from '@/components/editor/unreadPage'
import { PAGE_FRAME, type EditorFrame } from '@/components/editor/editorFrame'
import { PeekControls } from '@/components/peek/PeekControls'
import { TopBar } from '@/components/layout/TopBar'
import { failureText, isLost } from '@/lib/failure'
import { copiedPage, copyOf } from '@/lib/deviceCopies'
import { dropOlder } from '@/lib/ownTexts'
import { isHere, isKept, onSides, sideOf } from '@/lib/deviceSides'
import { pageOnDevice } from '@/lib/lastAnswers'
import { inShell } from '@/lib/shell'
import { tenantOfClient } from '@/lib/tenantClient'
import { useDefaultWidth, widthOfPage } from '@/lib/pageWidth'
import { loadMode } from '@/source/editMode'
import { t } from '@/i18n'
import { tcn } from '@/i18n/connection'
import { inPlace } from '@/lib/place'
import { useNewerPage } from '@/lib/newerPage'
import { isNewerFormat } from '@/lib/pageFormat'

const isAway = () => connection.state() === 'away'
const inDoubt = () => connection.state() === 'doubt'
const onReach = (fn: () => void) => {
  const off = [connection.subscribe(fn), onSides(fn)]
  return () => off.forEach((f) => f())
}

// What says nothing of the page itself: no answer, or a fault of the server's.
const isPassing = (e: Error) =>
  isLost(e) || (e instanceof ApiError && (e.status >= 500 || e.status === 429 || e.status === 426))

export function EditorHost({ space, id, frame = PAGE_FRAME }: { space: string; id: string; frame?: EditorFrame }) {
  // The line of a page that is shown as it was kept comes and goes under whichever bar the page has by then.
  const [note, setNote] = useState<KeptNote | null>(null)
  const [under] = useState(makeUnderBar)
  return (
    <UnderBarContext value={under}>
      {createPortal(
        <Reveal edge open={!!note}>
          {note && <KeptBar note={note} />}
        </Reveal>,
        under,
      )}
      <PageLoader space={space} id={id} frame={frame} onKept={setNote} />
    </UnderBarContext>
  )
}

// The editor's loader: reads the page, shows its state while it loads or when it cannot be read, and opens one
// editor session per page, in the full page or in a side peek (`frame`).
function PageLoader({
  space,
  id,
  frame,
  onKept,
}: {
  space: string
  id: string
  frame: EditorFrame
  onKept: (note: KeptNote | null) => void
}) {
  // Local drafts belong to a person: `local` in single-user mode.
  const userId = useSession().data?.user?.id ?? 'local'
  const { write, erase, quota } = useSpacePermissions()
  const { resolving } = useActiveSpace()
  // Counts the times `write` came on while this page was open: each starts a new editor session.
  const [gained, setGained] = useState(0)
  const wrote = useRef<boolean | null>(null)
  useEffect(() => {
    if (resolving) return
    const before = wrote.current
    wrote.current = write
    if (before !== false || !write) return
    // Gaining `write` while a page is open: the editor opens afresh, from a new
    // read (as every session does), so the draft this person has (here, on the
    // server) is weighed and offered as on any normal open. The viewer's session
    // never looked at it, and switching a live editor on must not look like typing.
    setGained((n) => n + 1)
  }, [write, resolving])

  // From before the page is read until the last save after it is left: what waits on this device is not sent beside it.
  useEffect(() => {
    const release = hold(pageOf(draftRef(userId, space, id)))
    // The editor inside is left after this.
    return () => void setTimeout(() => void waitForSaves(space, id).finally(release))
  }, [userId, space, id])

  // One session per page id. It reads its page once: later cache updates must
  // never reset what the person is typing.
  // The key is the same in a peek: one session per tab, whichever way the page was opened.
  const sessionKey = `${userId}/${space}/${id}/${gained}`
  // (Over a quota a page that was being written on goes on being typed: EditorSession.)
  const mayWrite = write || (erase && quota !== null)
  const {
    page,
    unread,
    read: hasRead,
    error,
    refetch,
    away,
    looksHere,
    noteRead,
    giveUp,
  } = useFreshPage(space, id, sessionKey, userId, mayWrite, write)
  // While the page loads, what it will look like as far as is known: the width its header named when it was last read
  // (else the person's default), and the way the person edits (a peek is rich text alone).
  const read = usePage(space, id).data
  // What was read a moment ago stands in until the page is here.
  const { page: seen, at, looking } = useSeenPage(space, id, !page)
  // In an app it stands there whole, to read, when the answer is late or does not come. (Not where this device has text
  // that the page would not show, unless it cannot be opened either.)
  const newer = isNewerFormat(seen)
  const shown = page ?? seen
  // (The page can become one while it is open: its session says so.)
  const [told, setTold] = useState<{ key: string; newer: boolean } | null>(null)
  const onNewer = useCallback((now: boolean) => setTold({ key: sessionKey, newer: now }), [sessionKey])
  const asRead = shown ? isNewerFormat(shown) : error ? false : undefined
  useNewerPage(sessionKey, told?.key === sessionKey ? told.newer : asRead)
  const late = useLate(inShell() && !!seen, sessionKey)
  const kept =
    inShell() &&
    !!seen &&
    (error ? isPassing(error) : (late || away) && !hasText(space, draftRefFor(userId, space, id)))
  // (After one failure it is not known yet whether there is a connection: it is being found out.)
  const doubt = useSyncExternalStore(connection.subscribe, inDoubt)
  const asking = !away && (!error || doubt)
  // In the editor without a connection, it is still the version from then.
  const opened = away && !hasRead ? unread?.copy.opened : undefined
  useEffect(() => {
    // (Whether it opens to be written on is about to be known.)
    if (opened !== undefined) onKept({ at: opened, asking: false, write: true, open: true })
    else if (!kept) onKept(null)
    else if (!looksHere) onKept({ at, asking, write: write && !newer })
  }, [onKept, opened, kept, looksHere, at, asking, write, newer])
  // The editor takes its place where it was read.
  const scrolled = useRef(0)
  const leaves = useCallback((y: number) => void (scrolled.current = y), [])
  const isOpen = !!page
  useLayoutEffect(() => {
    if (!isOpen || scrolled.current === 0) return
    const y = scrolled.current
    scrolled.current = 0
    return putBack(y)
  }, [isOpen])
  const width = widthOfPage((read ?? seen)?.meta, useDefaultWidth())

  // On a phone the page slides in, and its editor is made once it stands. One that has been made stays.
  const slides = useSliding() && frame.kind === 'page'
  const [made, setMade] = useState('')
  const wait = !!page && slides && made !== sessionKey
  if (page && !wait && made !== sessionKey) setMade(sessionKey)
  const [tap] = useState(() => new StillTap())
  useEffect(() => () => tap.drop(), [tap, sessionKey])
  const press = (button: string) => tap.keep(button)
  const known = useKnownDocument(space, id, page ?? seen)
  const head = useKnownHead(id, known, press, kept)
  const still = useStillPage({
    page: loadMode() === 'source' ? null : wait ? page : seen,
    head,
    space,
    userId,
    write: write && !isNewerFormat(page ?? seen),
    onPress: (text, at) => tap.press(text, at),
  })

  // A page that cannot be read takes no tap: the field, and the keyboard with it, go.
  useEffect(() => {
    if (error) tap.drop()
  }, [error, tap])

  if (page && !wait) {
    return (
      <EditorSession
        key={sessionKey}
        space={space}
        userId={userId}
        initial={page}
        unread={unread}
        onRead={noteRead}
        onRefused={giveUp}
        onNewer={onNewer}
        frame={frame}
        tap={tap}
      />
    )
  }
  if (kept)
    return (
      <>
        <FrameBar frame={frame} space={space} id={id} known={known} fixed />
        <KeptPage
          page={seen}
          space={space}
          head={head}
          width={width}
          write={write && !isNewerFormat(seen)}
          onLeave={leaves}
        />
      </>
    )
  if (error && !looking) {
    const missing = error instanceof ApiError && error.code === 'not_found'
    // Whatever was typed here and never saved is kept: offer it back.
    if (missing) return <MissingPage space={space} id={id} userId={userId} frame={frame} theirs={error.draft} />
    return (
      <>
        <FrameBar frame={frame} space={space} id={id} />
        <ErrorState
          // A side peek is shorter than a page.
          place={frame.kind === 'peek' ? 'list' : 'page'}
          error={error}
          message={t.fmt.labeled(t.editor.loadFailed, error.message)}
          onRetry={() => void refetch()}
          more={<BackLink frame={frame} />}
        />
      </>
    )
  }
  return (
    <>
      <FrameBar frame={frame} space={space} id={id} known={known} onPress={press} />
      <EditorSkeleton
        toolbar={write}
        width={width}
        mode={frame.kind === 'peek' ? 'rich' : loadMode()}
        head={frame.kind === 'peek' ? undefined : still}
        // With its text in it, the placeholder is not waited for.
        soon={!!seen && frame.kind !== 'peek' && still !== head}
        onPress={
          frame.kind === 'page' && known?.readOnly === false && loadMode() === 'rich'
            ? (text, at) => tap.press(text, at, true)
            : undefined
        }
      />
    </>
  )
}

// Whether this device has text that the page as it was kept does not show. (What the server had of it is shown.)
function hasText(space: string, ref: string): boolean {
  const d = loadDraft(ref)
  return d !== null && (d.confirmed === undefined || isHere(space))
}

// The page an editor session starts from: a read that began after the session was asked for, and so after the
// saves the page had pending then (usePage waits for them). Never a copy another session started from: going from
// the peek to the full page, or back, unmounts one editor in the same commit that mounts the other, and the cached
// page is still there. Once a session has its page it keeps it: a later change of the cache is not its business.
//
// While no answer comes, a page with text on this device that the server does not have opens on that text (`unread`):
// the session reads the page itself once it can. In an app a page that was opened before opens the same way once the app
// counts as not connected, for the person to write on.
type Here = Parameters<typeof unreadPage>[3]
// A page as it was last read, in this start or in one before, and when.
async function lastSeen(qc: QueryClient, space: string, id: string): Promise<{ page: Page; at: number } | null> {
  const { page, at } = seenPageAt(qc, space, id)
  return page ? { page, at } : pageOnDevice(tenantOfClient(qc) ?? '', space, id)
}
interface Opened {
  key: string
  mark: number
  page: Page | null
  unread?: UnreadPage
  // The session has read it since.
  read?: true
}
function useFreshPage(
  space: string,
  id: string,
  sessionKey: string,
  userId: string,
  mayWrite: boolean,
  // Without a limit that lets only what was begun go on.
  write: boolean,
) {
  const qc = useQueryClient()
  const query = usePage(space, id)
  const [open, setOpen] = useState<Opened>(() => ({ key: sessionKey, mark: pageReadMark(), page: null }))
  let current = open
  if (open.key !== sessionKey) {
    current = { key: sessionKey, mark: pageReadMark(), page: null }
    setOpen(current)
  }
  const data = query.data
  const fresh = data && pageReadAfter(data, current.mark) ? data : null
  if (!current.page && fresh) {
    current = { ...current, page: fresh }
    setOpen(current)
  }
  const kept = (error: ApiError, here?: Here, seen?: Page) => {
    const unread = unreadPage(qc, { space, id, userId, mayWrite }, error, here, seen)
    return unread && isNewerFormat(unread.page) ? null : unread
  }
  if (!current.page && !query.isFetching && isLost(query.error)) {
    const unread = kept(query.error)
    if (unread) {
      current = { ...current, page: unread.page, unread }
      setOpen(current)
    }
  }
  // It is known already that nothing answers: the page is not waited for, only what was still on its way when it was
  // left (the text may change by that).
  // (A page that an app has on the device is read from there.)
  const outOfReach = () => isAway() && sideOf(space, id) === 'server'
  const away = useSyncExternalStore(onReach, outOfReach)
  const waits = away && !current.page
  const { refetch } = query
  // For which session it was looked whether the device has something to open.
  const [looked, setLooked] = useState('')
  const openKept = useEffectEvent((here?: Here, seen?: { page: Page; at: number } | null) => {
    setLooked(sessionKey)
    const lost = Object.assign(new ApiError(0, 'network', tcn.reach.none.title), { lost: 'read' as const })
    const unread =
      kept(lost, here, seen?.page) ?? (seen ? openedPage({ space, id, userId, mayWrite: write }, lost, seen) : null)
    if (unread) setOpen((o) => (o.key === sessionKey && !o.page ? { ...o, page: unread.page, unread } : o))
  })
  useEffect(() => {
    if (!waits) return
    let over = false
    void waitForSaves(space, id)
      .then(() => settled(pageOf(draftRef(userId, space, id))))
      .then(async () => {
        // (A space that is kept goes to the device in a moment.)
        if (!isHere(space)) return { seen: inShell() && !isKept(space) ? await lastSeen(qc, space, id) : null }
        const [seen, device] = await Promise.all([lastSeen(qc, space, id), copiedPage(space, id)])
        return { here: { seen: seen?.page ?? null, device, synced: copyOf(space)?.synced ?? 0 } }
      })
      .then(({ here, seen }) => {
        if (over || !isAway() || sideOf(space, id) !== 'server') return
        // The device has a newer file than the text kept here, which the server had, or knows that the page was deleted.
        if (here && dropOlder(userId, space, id, here.device, here.synced)) void refetch()
        else openKept(here, seen)
      })
    return () => void (over = true)
  }, [waits, qc, space, id, userId, refetch])
  // What the cache holds was read before: read again. Its own effect, so it runs after the session it came from has
  // let go of the page (and started its last save).
  const stale = !current.page && !!data && !fresh
  useEffect(() => {
    if (stale) void refetch()
  }, [stale, sessionKey, refetch])
  const noteRead = useCallback(() => setOpen((o) => (o.key === sessionKey ? { ...o, read: true } : o)), [sessionKey])
  // The server refuses a page that was opened as it was kept, and on which nobody has typed: as if it had not been.
  const giveUp = useCallback(() => {
    setOpen((o) => (o.key === sessionKey ? { key: sessionKey, mark: pageReadMark(), page: null } : o))
    void refetch()
  }, [sessionKey, refetch])
  // An error only counts when there is no page to show: a failed read again offers to retry.
  return {
    page: current.page,
    unread: current.unread,
    read: !!current.read,
    looksHere: waits && looked !== sessionKey,
    noteRead,
    giveUp,
    error: current.page || query.isFetching ? null : query.error,
    refetch,
    away,
  }
}

// The bar above a page that is loading or cannot be shown: the page's own, or the peek's with its way out.
function FrameBar({
  frame,
  space,
  id,
  known,
  onPress,
  fixed,
}: {
  frame: EditorFrame
  space: string
  id: string
  // Of a page that is loading.
  known?: KnownDocument
  onPress?: (button: string) => void
  fixed?: boolean
}) {
  const urls = useUrls()
  const qc = useQueryClient()
  // Back leads to the page's folder where that is known by the time of the press, else to the home of the space.
  const up = () => {
    const folder = knownPage(qc, space, id)?.folder
    return folder ? urls.folder(folder) : urls.home()
  }
  return (
    <>
      {frame.kind === 'page' ? (
        <StillBar space={space} id={id} known={known} up={up} onPress={onPress} fixed={fixed} />
      ) : (
        <TopBar variant="panel">
          <PeekControls frame={frame} id={id} />
        </TopBar>
      )}
      <UnderBar />
    </>
  )
}

// Where to go from a page that cannot be shown: the recent pages, or, in a peek, back to the listing it is beside.
function BackLink({ frame }: { frame: EditorFrame }) {
  const urls = useUrls()
  if (frame.kind === 'peek')
    return (
      <Button variant="outline" size="sm" onClick={frame.onClose}>
        {t.common.close}
      </Button>
    )
  return (
    <Link to={urls.recent()} className="text-sm text-brand underline underline-offset-4">
      {t.editor.backToList}
    </Link>
  )
}

function MissingPage({
  space,
  id,
  userId,
  frame,
  theirs,
}: {
  space: string
  id: string
  userId: string
  frame: EditorFrame
  // The person's own draft that the server still has of a page that is gone.
  theirs?: PageDraft | null
}) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const urls = useUrls()
  const { write } = useSpacePermissions()
  const [ref] = useState(() => draftRefFor(userId, space, id))
  // One text is offered: what this device never sent, else the server's draft, else the copy of what was sent.
  const [{ local, server }] = useState(() => {
    const local = draftsToOpen(ref).local
    return { local, server: theirs ?? null }
  })
  const draft = local && (local.confirmed === undefined || !server) ? local : null
  const kept = draft ?? server
  // Come back to by the phone's bar, it gives way to Home; not with text to put back.
  usePlaceGone(frame.kind !== 'peek' && !kept)
  const [busy, setBusy] = useState(false)
  const title = draft ? draft.fields.title : typeof server?.meta.title === 'string' ? server.meta.title : ''
  const body = () => {
    if (!draft) return server?.body ?? ''
    if (draft.bodyText !== undefined) return draft.bodyText
    if (!draft.bodyJson) return draft.under ?? ''
    try {
      return docToMarkdown(draft.bodyJson)
    } catch {
      return ''
    }
  }

  const recover = async () => {
    setBusy(true)
    try {
      const api = spaceApi(space)
      const page = draft
        ? await recoverDraft(ref, draft, { create: (input) => api.createPage(input), toMarkdown: docToMarkdown })
        : await api.createPage(serverDraftToCreateInput(server!))
      // The server's draft is given up where the new page has its text.
      if (server && (!draft || draft.held === server.version))
        await api.deleteDraft(id, server.version, undefined, true).catch(() => {})
      if (!draft && local) clearHeld(ref, local.token)
      void invalidateListings(qc, space)
      toast.success(t.editor.recovered)
      if (frame.kind === 'peek') (frame.onPutBack ?? frame.onOpenPage)(page.id)
      else navigate(urls.page(page.id), { replace: true })
    } catch (e) {
      setBusy(false)
      toast.error(t.fmt.labeled(t.editor.recoverFailed, failureText(e)))
    }
  }

  return (
    <>
      <FrameBar frame={frame} space={space} id={id} />
      <div className="mx-auto flex max-w-[560px] flex-col items-center gap-4 px-5 py-20 text-center">
        <p className="text-sm text-muted-foreground">{frame.kind === 'peek' ? t.peek.notFound : t.editor.notFound}</p>
        {kept && (
          <KeptText
            heading={draft ? t.editor.recoverTitle : t.editor.keptTitle}
            help={draft && write ? inPlace(t.editor.recoverHelp, t.local.recoverHelp) : undefined}
            title={title}
            text={body}
            onRecover={write ? () => void recover() : undefined}
            busy={busy}
          />
        )}
        <BackLink frame={frame} />
      </div>
    </>
  )
}
