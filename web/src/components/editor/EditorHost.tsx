import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError, spaceApi } from '@/api/client'
import { connection } from '@/api/exchange'
import { usePlaceGone } from '@/lib/navPlaces'
import type { Page } from '@/api/types'
import {
  invalidateListings,
  seenPage,
  pageReadAfter,
  pageReadMark,
  useActiveSpace,
  usePage,
  useSession,
  useSpacePermissions,
  useUrls,
} from '@/api/hooks'
import { docToMarkdown } from '@/markdown'
import { draftRef, draftRefFor, draftsToOpen } from '@/editor/draftStore'
import { hold, pageOf, settled } from '@/editor/pageLock'
import { waitForSaves } from '@/editor/saveController'
import { recoverDraft } from '@/editor/recoverDraft'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/common'
import { EditorSkeleton } from '@/components/skeletons'
import { useSliding } from '@/components/ui/slide'
import { EditorSession } from '@/components/editor/EditorSession'
import { knownPage, useKnownDocument, useKnownHead, type KnownDocument } from '@/components/editor/PageHead'
import { StillBar } from '@/components/editor/StillBar'
import { useStillPage } from '@/components/editor/stillPage'
import { StillTap } from '@/components/editor/stillTap'
import { unreadPage, type UnreadPage } from '@/components/editor/unreadPage'
import { PAGE_FRAME, type EditorFrame } from '@/components/editor/editorFrame'
import { PeekControls } from '@/components/peek/PeekControls'
import { TopBar } from '@/components/layout/TopBar'
import { failureText, isLost } from '@/lib/failure'
import { useDefaultWidth, widthOfPage } from '@/lib/pageWidth'
import { loadMode } from '@/source/editMode'
import { t } from '@/i18n'
import { tcn } from '@/i18n/connection'
import { inPlace } from '@/lib/place'

const isAway = () => connection.state() === 'away'

// The editor's loader: reads the page, shows its state while it loads or when it cannot be read, and opens one
// editor session per page, in the full page or in a side peek (`frame`).
export function EditorHost({ space, id, frame = PAGE_FRAME }: { space: string; id: string; frame?: EditorFrame }) {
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
  const { page, unread, error, refetch } = useFreshPage(space, id, sessionKey, userId, mayWrite)
  // While the page loads, what it will look like as far as is known: the width its header named when it was last read
  // (else the person's default), and the way the person edits (a peek is rich text alone).
  const read = usePage(space, id).data
  // What was read a moment ago stands in until the page is here.
  const qc = useQueryClient()
  const seen = page ? null : seenPage(qc, space, id)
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
  const head = useKnownHead(id, known, press)
  const still = useStillPage({
    page: loadMode() === 'source' ? null : wait ? page : seen,
    head,
    space,
    userId,
    write,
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
        frame={frame}
        tap={tap}
      />
    )
  }
  if (error) {
    const missing = error instanceof ApiError && error.code === 'not_found'
    // Whatever was typed here and never saved is kept: offer it back.
    if (missing) return <MissingPage space={space} id={id} userId={userId} frame={frame} />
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

// The page an editor session starts from: a read that began after the session was asked for, and so after the
// saves the page had pending then (usePage waits for them). Never a copy another session started from: going from
// the peek to the full page, or back, unmounts one editor in the same commit that mounts the other, and the cached
// page is still there. Once a session has its page it keeps it: a later change of the cache is not its business.
//
// While no answer comes, a page with text on this device that the server does not have opens on that text (`unread`):
// the session reads the page itself once it can.
interface Opened {
  key: string
  mark: number
  page: Page | null
  unread?: UnreadPage
}
function useFreshPage(space: string, id: string, sessionKey: string, userId: string, mayWrite: boolean) {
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
  const kept = (error: ApiError) => unreadPage(qc, { space, id, userId, mayWrite }, error)
  if (!current.page && !query.isFetching && isLost(query.error)) {
    const unread = kept(query.error)
    if (unread) {
      current = { ...current, page: unread.page, unread }
      setOpen(current)
    }
  }
  // It is known already that nothing answers: the page is not waited for, only what was still on its way when it was
  // left (the text may change by that).
  const away = useSyncExternalStore(connection.subscribe, isAway)
  const waits = away && !current.page
  const openKept = useEffectEvent(() => {
    const lost = Object.assign(new ApiError(0, 'network', tcn.reach.none.title), { lost: 'read' as const })
    const unread = kept(lost)
    if (unread) setOpen((o) => (o.key === sessionKey && !o.page ? { ...o, page: unread.page, unread } : o))
  })
  useEffect(() => {
    if (!waits) return
    let over = false
    void waitForSaves(space, id)
      .then(() => settled(pageOf(draftRef(userId, space, id))))
      .then(() => {
        if (!over && isAway()) openKept()
      })
    return () => void (over = true)
  }, [waits, space, id, userId])
  // What the cache holds was read before: read again. Its own effect, so it runs after the session it came from has
  // let go of the page (and started its last save).
  const stale = !current.page && !!data && !fresh
  const { refetch } = query
  useEffect(() => {
    if (stale) void refetch()
  }, [stale, sessionKey, refetch])
  // An error only counts when there is no page to show: a failed read again offers to retry.
  return {
    page: current.page,
    unread: current.unread,
    error: current.page || query.isFetching ? null : query.error,
    refetch,
  }
}

// The bar above a page that is loading or cannot be shown: the page's own, or the peek's with its way out.
function FrameBar({
  frame,
  space,
  id,
  known,
  onPress,
}: {
  frame: EditorFrame
  space: string
  id: string
  // Of a page that is loading.
  known?: KnownDocument
  onPress?: (button: string) => void
}) {
  const urls = useUrls()
  const qc = useQueryClient()
  // Back leads to the page's folder where that is known by the time of the press, else to the home of the space.
  const up = () => {
    const folder = knownPage(qc, space, id)?.folder
    return folder ? urls.folder(folder) : urls.home()
  }
  if (frame.kind === 'page') return <StillBar space={space} id={id} known={known} up={up} onPress={onPress} />
  return (
    <TopBar variant="panel">
      <PeekControls frame={frame} id={id} />
    </TopBar>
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

function MissingPage({ space, id, userId, frame }: { space: string; id: string; userId: string; frame: EditorFrame }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const urls = useUrls()
  const { write } = useSpacePermissions()
  const [ref] = useState(() => draftRefFor(userId, space, id))
  // Putting text back makes a page: only for someone who may.
  const [draft] = useState(() => (write ? draftsToOpen(ref).local : null))
  // Come back to by the phone's bar, it gives way to Home; not with text to put back.
  usePlaceGone(frame.kind !== 'peek' && !draft)
  const [busy, setBusy] = useState(false)
  const preview = (() => {
    if (draft?.bodyText !== undefined) return draft.bodyText.slice(0, 400)
    if (!draft?.bodyJson) return ''
    try {
      return docToMarkdown(draft.bodyJson).slice(0, 400)
    } catch {
      return ''
    }
  })()

  const recover = async () => {
    if (!draft) return
    setBusy(true)
    try {
      const page = await recoverDraft(ref, draft, {
        create: (input) => spaceApi(space).createPage(input),
        toMarkdown: docToMarkdown,
      })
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
        {draft && (
          <section className="w-full rounded-lg border p-4 text-left">
            <h2 className="text-sm font-medium">{t.editor.recoverTitle}</h2>
            <p className="mt-1 text-xs text-muted-foreground">{inPlace(t.editor.recoverHelp, t.local.recoverHelp)}</p>
            {(draft.fields.title || preview) && (
              <div className="mt-3 rounded-md bg-muted p-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words">
                {draft.fields.title && <div className="mb-1 font-medium">{draft.fields.title}</div>}
                {preview}
              </div>
            )}
            <Button className="mt-3" size="sm" disabled={busy} onClick={() => void recover()}>
              {busy ? t.editor.recovering : t.editor.recover}
            </Button>
          </section>
        )}
        <BackLink frame={frame} />
      </div>
    </>
  )
}
