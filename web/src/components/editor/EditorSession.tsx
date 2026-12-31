import { usePresence } from '@/hooks/usePresence'
import { editorColumn, editorStrip, editorToolbarColumn, sourceColumn } from '@/components/layout/frames'
import {
  type CSSProperties,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { useLocation, useNavigate, type Location } from 'react-router'
import { isSettingsHop } from '@/components/settings/useSettings'
import { useQueryClient } from '@tanstack/react-query'
import { useEditor } from '@tiptap/react'
import { toast } from 'sonner'
import { api, isUnauthenticated, onSignedOut, type SpaceApi } from '@/api/client'
import { connection } from '@/api/exchange'
import { rescueText } from '@/lib/rescuedText'
import { isRestoring } from '@/lib/navPlaces'
import { MS } from '@/lib/motion'
import { drawnNow } from '@/lib/swiped'
import { clearCurrentPage, publishCurrentPage } from '@/lib/currentPage'
import { getSplitRatio } from '@/lib/editPrefs'
import { editorBar, SPLIT_GRID, SplitDivider } from './SplitDivider'
import { composeFile, headerText } from '@/source/fileText'
import {
  draftLabelKey,
  invalidateDraftLabels,
  invalidateListings,
  keepSeen,
  seenPage,
  keys,
  usePageLinks,
  useSpaceApiOf,
  useActiveSpace,
  useSpacePermissions,
  useTags,
  useUsedSources,
  useAppearance,
  useTree,
  useUrls,
} from '@/api/hooks'
import type { Page, PageMeta } from '@/api/types'
import type { VersionContent } from '@/diff'
import { docToMarkdown, markdownToDoc, type DocJSON } from '@/markdown'
import { planRestore, planReturn, type Content, type RestorePlan, type UnreadPlan } from '@/editor/draftRestore'
import {
  copyNow,
  draftRefFor,
  draftStoreFor,
  draftsToOpen,
  parseSavedMarker,
  savedMarkerKey,
  type StoredDraft,
} from '@/editor/draftStore'
import { offer, offerOthers } from '@/editor/keptDrafts'
import { keepHere, losesText } from '@/editor/leaveRule'
import { noteLeft } from '@/editor/lastRead'
import { LateBound } from '@/editor/lateBound'
import { LiveDraft } from '@/editor/liveDraft'
import { pageOf, settled } from '@/editor/pageLock'
import {
  buildSave,
  fieldsOf,
  othersOf,
  SaveController,
  storePace,
  sameData,
  waitForSaves,
  type ConflictInfo,
  type Fields,
  type Merge,
} from '@/editor/saveController'
import { showInPlace } from '@/editor/showInPlace'
import { actingPersonId } from '@/lib/currentPerson'
import { tenantOfClient } from '@/lib/tenantClient'
import { useNewerText } from '@/lib/newerPage'
import { noteFiled } from '@/lib/ownTexts'
import { holdPage, isHere, isKept, keepsAnswersOf, onSides, sideOf } from '@/lib/deviceSides'
import { loadMode, saveMode, type EditMode } from '@/source/editMode'
import type { SourceHandle } from '@/source/SourceEditor'
import { dropOldSource, saveRawSource, setAsideSource, takeOldSource, type RawSource } from '@/source/rawSources'
import { useSourceView } from '@/source/useSourceView'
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
import { HistorySkeleton, SourceSkeleton } from '@/components/skeletons'
import { arrive } from '@/components/ui/arrive'
import { Reveal } from '@/components/ui/motion'
import { PageWithin } from '@/components/ui/PageWithin'
import { chunk } from '@/lib/chunk'
import { ErrorState } from '@/components/common'
import { setEditableQuietly } from '@/components/editor/editable'
import { Breadcrumbs } from '@/components/files/Breadcrumbs'
import { PageReminder, ReminderBell } from '@/components/todos/PageReminder'
import { useTodosAvailable } from '@/components/todos/useTodosAvailable'
import { remindersChanged, remindsHere } from '@/lib/reminders'
import { BarGroup, BarStrip } from '@/components/layout/BarStrip'
import { LeaveQuestion } from '@/components/layout/LeaveQuestion'
import { UnderBar } from '@/components/editor/UnderBar'
import { TopBar } from '@/components/layout/TopBar'
import { BarPageTitle } from '@/components/layout/BarPageTitle'
import { FOLD, hideFrom } from '@/components/layout/topBarFold'
import { topBarButton } from '@/components/layout/topBarStyles'
import { AutoTextarea } from '@/components/editor/AutoTextarea'
import { BacklinksFrame } from '@/components/editor/BacklinksFrame'
import { ImagePopover, LinkPopover, SelectionBubble } from '@/components/editor/BubbleToolbar'
import { ConflictDialog } from '@/components/editor/ConflictDialog'
import { EditorTools } from '@/components/editor/EditorTools'
import type { Under } from '@/lib/scrolledUnder'
import { useIsMobile, useTouchPhone } from '@/hooks/use-mobile'
import { cn } from '@/lib/utils'
import { useLowView } from '@/hooks/use-visual-viewport'
import { useBarAhead, useBarPlace } from '@/components/editor/barPlace'
import { useFilePickers } from '@/components/editor/useFilePickers'
import { forwardScroll, useBarAheadPlace, useEditBarHeight, useKeyboardShell } from '@/components/editor/keyboardShell'
import { ownScroller, useFieldShell, useOwnScroll, useScrollsItself } from '@/components/editor/ownScroll'
import type { EditorFrame } from '@/components/editor/editorFrame'
import { PageMenu } from '@/components/editor/PageMenu'
import { CoverBanner } from '@/components/editor/CoverBanner'
import { CoverDialog } from '@/components/editor/CoverDialog'
import { pageImages, saveCover, type PageImage } from '@/components/editor/cover'
import { coverOf } from '@/components/editor/coverOf'
import { PeekControls } from '@/components/peek/PeekControls'
import { EditorToolbar } from '@/components/editor/EditorToolbar'
import { TableControls } from '@/components/editor/table/TableControls'
import { MovePageDialog } from '@/components/editor/MovePageDialog'
import { createPageExtensions } from '@/components/editor/pageExtensions'
import { headingAnchorsOf } from '@/components/editor/headingAnchors'
import { findLink, LinkReport, pageLinksOf, type PageLinkTarget } from '@/components/editor/pageLinks'
import { anchorOfHash } from '@/lib/anchors'
import { PageLinkPicker } from '@/components/editor/PageLinkPicker'
import { useRestored, useSaveEvents, useSaveNotices } from '@/components/editor/pageSaving'
import { SaveIndicator, SaveNews, useSaidAway } from '@/components/editor/SaveIndicator'
import { useAskedRetry } from '@/components/editor/useCalmSave'
import { useMergeNews } from '@/components/editor/mergeNews'
import { TagsEditor } from '@/components/editor/TagsEditor'
import { PageHeaderIcon } from '@/components/icons/PageHeaderIcon'
import { PageActions } from '@/components/editor/PageActions'
import { coverKey, headKey, TitleRow } from '@/components/editor/PageHead'
import { useFileOps } from '@/components/files/FileOps'
import { PageText } from '@/components/editor/PageText'
import { PANEL_WAITING, PropertyPanel } from '@/components/editor/propertyPanelPart'
import { fieldsKey, subtitleKey, textKey } from '@/components/editor/stillPage'
import type { StillTap } from '@/components/editor/stillTap'
import { planUnread, type UnreadPage } from '@/components/editor/unreadPage'
import { usePageStyle } from '@/lib/icons/useStyles'
import { SystemFields } from '@/components/editor/SystemFields'
import { SourcesEditor } from '@/components/editor/SourceEditor'
import { DEFAULT_SOURCES } from '@/lib/sources'
import { useMaxUpload } from '@/components/editor/useMaxUpload'
import { useTypeRule } from '@/lib/refusedTypes'
import { failureText } from '@/lib/failure'
import { readAhead } from '@/lib/staleChunk'
import { inShell, sharesPdf } from '@/lib/shell'
import { byLinkOnly, seesHistory } from '@/lib/permissions'
import { pageAttachments, sendsFiles } from '@/lib/sendOut'
import { isStorageCause, STORAGE_BUDGET_PATH } from '@/lib/storageCause'
import { tp } from '@/i18n/pressure'
import { addressToUrl, resolveAddress } from '@/lib/fileAddress'
import { noteWrote, wroteKey } from '@/lib/homePrefs'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { onPageSaved } from '@/lib/pageEvents'
import { pageWidthOf, useDefaultWidth, type PageWidth } from '@/lib/pageWidth'
import { savePageWidth } from '@/components/editor/width'
import { getUploadOriginal } from '@/lib/uploadPrefs'
import { FORMAT_KEY, isNewerFormat } from '@/lib/pageFormat'
import { LostAccess } from '@/components/sharing/lostAccess'
import { LostBar } from '@/components/sharing/LostBar'
import { useCanShare } from '@/components/sharing/ShareButton'
import { PageShareDialog } from '@/components/sharing/PageShareDialog'
import { t } from '@/i18n'
import { tcn } from '@/i18n/connection'
import { Checkbox } from '@/components/ui/checkbox'

// The history of a page (and the comparison code with it) loads when it is first
// opened: someone who only writes never pays for it.
const loadHistory = () => import('@/components/history/HistoryMode')
const HistoryMode = chunk(loadHistory)
// The source view brings a code editor with it; it loads when first shown.
const SourceEditor = chunk(() => import('@/source/SourceEditor'))
// Who links to the page: a chunk of its own, loaded when the panel is first opened.
const BacklinksPanel = chunk(() => import('@/components/editor/BacklinksPanel'))

// The id of the page at `path` (from the root of the space), from the listing of its folder; undefined when there
// is none. The name is matched as written first, then without regard to case (as a file system may).
async function pageAtPath(client: SpaceApi, path: string): Promise<string | undefined> {
  const slash = path.lastIndexOf('/')
  const folder = slash < 0 ? '' : path.slice(0, slash)
  const lower = path.toLowerCase()
  let loose: string | undefined
  let cursor: string | undefined
  // A folder of thousands of pages is not listed to its end for one click.
  for (let round = 0; round < 10; round++) {
    const list = await client.listPages({ folder, limit: 200, ...(cursor ? { cursor } : {}) })
    for (const p of list.items) {
      if (p.path === path) return p.id
      if (!loose && p.path.toLowerCase() === lower) loose = p.id
    }
    if (!list.next) break
    cursor = list.next
  }
  return loose
}

// Side by side needs room: on a narrow screen that choice shows the editor alone.
const WIDE = '(min-width: 768px)'
const subscribeWide = (cb: () => void) => {
  const mq = window.matchMedia(WIDE)
  mq.addEventListener('change', cb)
  return () => mq.removeEventListener('change', cb)
}
const isWide = () => window.matchMedia(WIDE).matches
// From `lg` on the backlinks stand beside the page; below it they cover it.
const BESIDE = '(min-width: 1024px)'
const subscribeBeside = (cb: () => void) => {
  const mq = window.matchMedia(BESIDE)
  mq.addEventListener('change', cb)
  return () => mq.removeEventListener('change', cb)
}
const isBeside = () => window.matchMedia(BESIDE).matches

// What scrolls under a bar of the editor: the source text, the rich pane beside it, the panel of a peek, or the page (which
// does so in the window, or in its own scroller while the bar at the bottom is up).
const underNothing: Under = () => null
const underSource: Under = (bar) => ({
  box: bar.closest('[data-editor-shell]')?.querySelector('.cm-scroller'),
  window: false,
})
const underPane: Under = (bar) => ({ box: bar.parentElement, window: false })
const underPanel: Under = (bar) => ({ box: bar.closest('[data-keyboard-scroller]'), window: false })
const underPage: Under = (bar) => ({ box: bar.closest('[data-keyboard-scroller]'), window: true })

// A page that a newer version made is shown as it is, whatever text of the person's there is besides.
function besideNewer(file: Page, plan: RestorePlan): { restore: RestorePlan; own: Content | null } {
  const { draft: _draft, ...bare } = file
  void _draft
  const { seed } = planRestore(bare, null, docToMarkdown, (md) => md)
  return {
    restore: { kind: 'file', dropLocal: 'dropLocal' in plan && plan.dropLocal, seed },
    own: plan.kind === 'file' ? null : plan.content,
  }
}

// A text of the person's as a page of its own, to be copied: the header with what they wrote in it, and the body.
function wholeText(page: Page, fields: Fields, body: string): string {
  const {
    id: _id,
    [FORMAT_KEY]: _format,
    ...meta
  } = buildSave(page, { ...fields, body: undefined }, () => page.body)?.meta ?? page.meta
  void [_id, _format]
  return composeFile(headerText(meta), body)
}

// One page being edited: its draft, its saves, and everything shown of it. It runs as the full page (`frame` of kind
// 'page') or in a side peek beside a listing ('peek'), where it is rich text only, leaves the window's title and the
// focus alone, and hands whatever would leave the page (a link, the history, a delete) to the panel.
export function EditorSession({
  space,
  userId,
  initial,
  unread,
  onRead,
  onRefused,
  onNewer,
  frame,
  tap,
}: {
  space: string
  userId: string
  initial: Page
  // `initial` only stands in for the page, which could not be read: it opens on the text this device keeps.
  unread?: UnreadPage
  // That page has been read since; or it was refused, and nobody had typed on it.
  onRead?: () => void
  onRefused?: () => void
  // Whether a newer version made the page, as it is by now.
  onNewer: (newer: boolean) => void
  frame: EditorFrame
  // A tap into the text of the page while it slid in.
  tap?: StillTap
}) {
  const peek = frame.kind === 'peek' ? frame : null
  const inPeek = peek !== null
  const qc = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const urls = useUrls()
  const client: SpaceApi = useSpaceApiOf(space)
  const tree = useTree()
  const tags = useTags()
  const sourceList = useUsedSources()
  const appearance = useAppearance()
  const presets = appearance.data?.sourcePresets ?? DEFAULT_SOURCES
  // Without `write` the page is shown and nothing about it can be changed: no
  // typing, no draft, no move or delete, no going back to a version.
  // Over a quota `write` is off while `erase` stays (docs/api.md, "Read-only over a quota"): the page opens read only,
  // except one with a draft that was being typed (or one that was open for typing when the space went over): that
  // goes on being typed and stored as a draft, and the version is what is refused.
  const { write: canWrite, manage, erase, quota } = useSpacePermissions()
  // The source view shows the body only; an administrator of the space can bring the header's YAML into it.
  const [withHeader, setWithHeader] = useState(false)
  // The page file, without the draft that came with it.
  const [file] = useState<Page>(() => {
    const { draft: _draft, ...rest } = initial
    void _draft
    return rest
  })
  // What the browser kept from an earlier visit (closed tab, failed request,
  // signed out) and what the server holds as a draft are both weighed against
  // the file before anything is shown: by content and lineage, not by clocks.
  const [ref] = useState(() => draftRefFor(userId, space, initial.id))
  const [drafts] = useState(() => draftStoreFor(ref, undefined, () => sideOf(space, initial.id) === 'device'))
  const [typingKept] = useState(
    () => erase && !canWrite && quota !== null && (initial.draft != null || draftsToOpen(ref).local !== null),
  )
  const [openedWritable] = useState(canWrite)
  // Somebody who can only read the space, and whom the page itself lets edit: its text, and its title where that is given
  // (docs/api.md, "Editing in the space"). The rest of the header is as for a reader.
  const [byPage] = useState(() => (canWrite ? undefined : initial.pageAccess))
  const mayWrite = canWrite || !!byPage || (erase && quota !== null && (typingKept || openedWritable))
  // What this browser kept is the text of someone who could write; it is not offered back.
  const [{ local, others }] = useState(() => (mayWrite ? draftsToOpen(ref) : { local: null, others: [] }))
  // `own`: the person's text that is not in a page that a newer version made. The page is shown, and that is offered beside it.
  const [{ restore, unreadable, own }] = useState(
    (): { restore: RestorePlan | UnreadPlan; unreadable: StoredDraft | null; own?: Content | null } => {
      if (unread) return { restore: planUnread(unread), unreadable: null }
      const plan = (draft: StoredDraft | null) =>
        planRestore(mayWrite ? initial : file, draft, docToMarkdown, (md) => docToMarkdown(markdownToDoc(md)))
      try {
        if (isNewerFormat(initial)) return { ...besideNewer(file, plan(local)), unreadable: null }
        return { restore: plan(local), unreadable: null }
      } catch (e) {
        if (!local) throw e
        // A draft with a body this version cannot read: the page opens as if there were none.
        if (isNewerFormat(initial)) return { ...besideNewer(file, plan(null)), unreadable: local }
        return { restore: plan(null), unreadable: local }
      }
    },
  )
  const [ownText, setOwnText] = useState(own ?? null)
  const content: Content | null = restore.kind === 'file' ? null : restore.content
  const [fields, setFields] = useState<Fields>(() => (content ? content.fields : fieldsOf(initial.meta)))
  // What has been typed, readable when a request runs (see LiveDraft).
  const [live] = useState(() => new LiveDraft(fields, docToMarkdown))
  const [conflict, setConflict] = useState<ConflictInfo | null>(null)
  const [conflictOpen, setConflictOpen] = useState(false)
  const [moveOpen, setMoveOpen] = useState(false)
  // The Share dialog, and the space as it is shared. The button of the bar is an account's, and not in a peek, which has
  // the bar of a side panel; the page's menu has "Share…" wherever the space is the person's.
  const [shareOpen, setShareOpen] = useState(false)
  const shared = useActiveSpace().spaces.find((s) => s.id === space)
  const lost = useContext(LostAccess)
  // Who only reads a space by its link is not shown what was taken out of a page before.
  const history = !lost && seesHistory(shared)
  // By the link alone the dialog has only the copy of the page: nothing to open where no copy may be made.
  const sharable = !!shared && !lost && !(byLinkOnly(shared) && shared.canExport === false)
  const canShare = useCanShare() && !peek && sharable
  // The reminder picker of the page: opened by the bell of the bar, the page's menu and the reminder line.
  const [remindOpen, setRemindOpen] = useState(false)
  const remindAvailable = useTodosAvailable() && remindsHere() && !peek
  const [deleteOpen, setDeleteOpen] = useState(false)
  // The full page opens with its history when it was asked for from a peek ("History" there opens the full page).
  const [historyOpen, setHistoryOpen] = useState(
    () => !peek && (location.state as { openHistory?: boolean } | null)?.openHistory === true,
  )
  // Asked for once: the entry forgets it, so a reload (or coming back to it) opens the page as it is.
  const askedHistory = useRef(historyOpen)
  useEffect(() => {
    if (!askedHistory.current) return
    askedHistory.current = false
    const rest: Record<string, unknown> = { ...(location.state as Record<string, unknown> | null) }
    delete rest.openHistory
    void navigate(
      { pathname: location.pathname, search: location.search, hash: location.hash },
      { replace: true, state: Object.keys(rest).length ? rest : null },
    )
  }, [location, navigate])
  // In a peek the history is the full page's: there is no room for it in the panel.
  const openHistory = history ? () => (peek ? peek.onExpand({ openHistory: true }) : setHistoryOpen(true)) : undefined
  const subtitleRef = useRef<HTMLTextAreaElement>(null)
  const phone = useIsMobile()
  // What the bar of a phone watches to name the page (BarPageTitle): the big title, and the tools stuck under the bar.
  const titleRef = useRef<HTMLTextAreaElement>(null)
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null)

  // Computed once: a brand-new blank page puts the cursor in the body.
  const [startInBody] = useState(
    () => !fields.title && !content?.doc && (content?.markdown ?? initial.body).trim() === '',
  )
  const [initialDoc] = useState(() => content?.doc ?? markdownToDoc(content?.markdown ?? initial.body))

  // Called when another tab or device changed the server's copy and this one has
  // nothing unsaved.
  const [reload] = useState(() => new LateBound<[Page]>())
  const [mergeShown] = useState(() => new LateBound<[Merge]>())
  const [savedOnMerge] = useState(() => new LateBound<[from: string, rev: string]>())
  const [wasRead] = useState(() => new LateBound<[Page, RestorePlan, boolean]>())
  const [refused] = useState(() => new LateBound<[]>())
  // What the person's listings name the page by now: the draft's label while there is one, else the file's. A listing
  // is read again only when what is stored or dropped changes it.
  const listedAs = useRef<string | null>(null)
  const relabel = (meta: PageMeta, body: string, read: boolean) => {
    const key = draftLabelKey(meta, body)
    const opened = initial.draft ?? file
    listedAs.current ??= draftLabelKey(opened.meta, opened.body)
    if (key === listedAs.current) return
    listedAs.current = key
    remindersChanged()
    if (read) void invalidateDraftLabels(qc, space)
  }
  const [controller] = useState(
    () =>
      new SaveController({
        scope: space,
        page: file,
        draft: initial.draft,
        seed: restore.seed,
        draftToken: restore.kind === 'file' ? undefined : restore.token,
        // Who writes by the space's link is told how long to wait between two stores.
        ...(shared?.storeAfter ? storePace(shared.storeAfter) : {}),
        unread: unread && {
          error: unread.error,
          copy: unread.copy,
          untouched: unread.untouched,
          onRefused: refused.call,
          now: () => {
            if (!unread.untouched) return copyNow(unread.copy)
            const { local } = draftsToOpen(ref)
            return local?.confirmed === undefined ? local : null
          },
          plan: (page, now, gone) =>
            planReturn(page, now, gone, docToMarkdown, (md) => docToMarkdown(markdownToDoc(md))),
          onRead: wasRead.call,
        },
        onExternalChange: reload.call,
        onMerge: mergeShown.call,
        onSavedOn: savedOnMerge.call,
        reachable: () => connection.state() !== 'away' || sideOf(space, initial.id) === 'device',
        read: live.read,
        api: {
          putDraft: (id, input, opts) => client.putDraft(id, input, opts),
          deleteDraft: (id, version, rev) => client.deleteDraft(id, version, rev),
          commit: (id, version) => client.commitPage(id, version),
          // (Another window may be sending the very text this one was opened on: see usePage.)
          getPage: (id) => (unread ? settled(pageOf(ref)).then(() => client.getPage(id)) : client.getPage(id)),
        },
        // What the editor would write for the original text, so an edit that
        // is undone again is recognized as no change at all.
        normalizeBody: (md) => docToMarkdown(markdownToDoc(md)),
        drafts,
        readDraft: live.readStorable,
        keepsUnder: inShell(),
        // The lists show the file, but for the label of a page the person has a
        // draft of: a store or a drop that changes it reads the listings again.
        onStored: (id, stored) => {
          keepSeen(qc, space, id, null)
          noteWrote(wroteKey(userId, space), id)
          relabel(stored.meta, stored.body, true)
        },
        onDropped: (page) => relabel(page.meta, page.body, true),
        // This also runs when the commit lands after the editor was left.
        onCommitted: (page) => {
          keepSeen(qc, space, page.id, null)
          noteWrote(wroteKey(userId, space), page.id)
          relabel(page.meta, page.body, false)
          if (userId === actingPersonId() && sideOf(space, page.id) === 'server') {
            if (isKept(space)) noteFiled(userId, space, page)
            else if (keepsAnswersOf(userId, tenantOfClient(qc) ?? '', space))
              noteFiled(userId, space, page, undefined, false)
          }
          void invalidateListings(qc, space, false)
        },
        onConflict: (info) => {
          setConflict(info)
          setConflictOpen(true)
        },
      }),
  )
  // The page is asked of whom it was read from (the server, or the device of an app that keeps the space) until all of it is
  // saved. Declared before what attaches the controller, which may save at once.
  useLayoutEffect(() => {
    const release = holdPage(space, initial.id, initial, !!unread)
    return () => void setTimeout(() => void waitForSaves(space, initial.id).finally(release))
  }, [space, initial, unread])
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot)
  // A newer version made the page: it is only read here (lib/pageFormat), and its file can be moved and deleted. It can
  // become one while it is open.
  const { newer } = controller
  useLayoutEffect(() => onNewer(newer), [onNewer, newer])
  const write = !newer && mayWrite
  // Saving a version is refused while the space is read only over a quota; drafts are not.
  const versions = !newer && (canWrite || !!byPage)
  const readOnly = !write
  const headerFixed = readOnly || !!byPage
  const readOnlyRef = useRef(readOnly)
  const versionsRef = useRef(versions)
  useEffect(() => {
    readOnlyRef.current = readOnly
    versionsRef.current = versions
  })
  const onDevice = useSyncExternalStore(onSides, () => sideOf(space, initial.id) === 'device')
  // Left, what was kept of the page is older than what was written here: kept is what the file has, once it has it all.
  useEffect(
    () => () => {
      // (Opened as it was kept, and only looked at: that is still what the server gave last.)
      if (!controller.isRead && !controller.hasUnsaved()) return
      keepSeen(qc, space, initial.id, null)
      void Promise.resolve()
        .then(() => waitForSaves(space, initial.id))
        .then(() => {
          if (seenPage(qc, space, initial.id) || controller.isDiscarded || controller.hasUnsaved()) return
          if (controller.state === 'saved') keepSeen(qc, space, initial.id, controller.page)
        })
    },
    [qc, space, initial.id, controller],
  )
  useSaveNotices(controller, snapshot, initial.id)
  // Reads the whole page as a save would write it (the header with the values as edited, then the body as Markdown),
  // while the editor is there; what it returns holds that in memory for the person to copy. Null: nothing to read, or
  // text of the source view that does not read, which that view holds whole.
  const rescueWhole = useRef<() => (() => void) | null>(() => null)

  // The app has asked, or found nothing to ask about: the browser does not ask again.
  const agreed = useRef(false)

  // Declared before useEditor on purpose: React runs cleanups in declaration
  // order, so the unsaved content is captured while the editor still exists.
  useSaveEvents(controller, {
    onDevice,
    id: initial.id,
    text: ref,
    agreed,
    maySave: () => !readOnlyRef.current && versionsRef.current,
    rescue: () => rescueWhole.current(),
  })
  // Left with text the server does not have: what was read of the page serves should nothing answer when it is opened
  // again. (After the text has been written here, above.)
  useEffect(
    () => () => {
      const token = controller.keptAs
      if (!token || !controller.hasUnsaved()) return
      noteLeft(ref, { token, page: controller.page, body: controller.shownBody })
      // Without a connection the lists are the device's, which name the page by this text (lib/ownTexts).
      if (isHere(space)) void invalidateDraftLabels(qc, space)
    },
    [controller, ref, qc, space],
  )

  // Before anything is stored: what this page cannot open stays, and its owner is shown the words of it.
  useEffect(() => {
    if (!unreadable) return
    drafts.hold(unreadable.token)
    offer(unreadable)
  }, [unreadable, drafts])
  useEffect(() => {
    if (!unread) offerOthers(initial, others)
  }, [initial, others, unread])

  useRestored(restore, local, drafts, live, controller)

  // Tells the source view (when it is open) that something changed outside it.
  const noteRich = useRef<(what?: { fields?: boolean; force?: boolean }) => void>(() => {})
  // The header being edited changed outside the source view: its text shows it again (see useSourceView).
  const noteHeader = useRef<() => void>(() => {})
  // Brings the editor up to date with text typed in the source view.
  const [settleRich] = useState(() => new LateBound<[]>())
  const [uploadLanded] = useState(() => new LateBound<[string]>())
  // The page's own extensions (see pageExtensions.ts). A page that is open always
  // exists on the server, so it always has an id to upload files under.
  const getMaxUpload = useMaxUpload()
  const types = useTypeRule(space)
  // What the server knows of the links of this page (broken ones, current titles).
  const pageLinks = usePageLinks(initial.id)
  const [linkReport] = useState(() => new LinkReport())
  const [openLink] = useState(() => new LateBound<[PageLinkTarget]>())
  const [extensions] = useState(() =>
    createPageExtensions(
      {
        space,
        pageId: initial.id,
        getFolder: () => controller.page.folder,
        getMaxUpload,
        getTypes: types.getTypes,
        onTypesRefused: types.onTypesRefused,
        upload: (file, name) => client.uploadAsset(initial.id, file, name),
        getOriginal: getUploadOriginal,
        notify: (message, error) =>
          void toast.error(
            message,
            isStorageCause(error)
              ? { action: { label: tp.refused.storageLink, onClick: () => void navigate(STORAGE_BUDGET_PATH) } }
              : undefined,
          ),
        beforeInsert: settleRich.call,
        afterInsert: uploadLanded.call,
      },
      {
        getFolder: () => controller.page.folder,
        getLinks: linkReport.get,
        open: openLink.call,
      },
    ),
  )

  const editor = useEditor({
    extensions,
    content: initialDoc,
    editable: !readOnly,
    // A peek is opened to look at a page beside a list: the focus stays with the panel (see PeekPanel).
    autofocus: startInBody && !readOnly && !peek ? 'start' : false,
    editorProps: { attributes: { class: 'pb-prose', 'aria-label': t.editor.bodyLabel } },
    onUpdate: ({ editor: ed }) => {
      // Always the editor that is live: in development React creates and
      // discards a first one, and that one must never be read from.
      live.attachEditor(ed)
      live.bodyChanged()
      controller.markDirty()
      noteRich.current()
    },
  })

  useEffect(() => {
    if (editor) live.attachEditor(editor)
  }, [editor, live])
  useEffect(() => {
    if (editor) tap?.open(editor, shellRef.current)
  }, [editor, tap])
  // Where the tools are: at the top of the page, or above the keyboard in a window that is narrow or low (barPlace.ts),
  // and whether the page is laid out inside what the keyboard leaves. A narrow touch window has no format bar at the top
  // at all. (Not for a page that has just become read-only, before the editor is told so.)
  const touchPhone = useTouchPhone()
  const { place, shell: writing, stays: barStays, comes: barComes } = useBarPlace(editor, !readOnly)
  // One pair of file inputs for both bars, kept while either comes and goes.
  const pickers = useFilePickers(editor, types.rule)
  const keyboardBar = place === 'keyboard'
  // The role can change while the page is open (the list of spaces is read again).
  useEffect(() => {
    if (editor) setEditableQuietly(editor, !readOnly)
  }, [editor, readOnly])

  // The links the server reports are drawn on the editor's links (broken ones, hover text).
  useEffect(() => {
    linkReport.set(pageLinks.data?.items)
    if (editor) pageLinksOf(editor)?.refresh()
  }, [editor, pageLinks.data, linkReport])
  // A link to a page opens it in the app (Ctrl/⌘-click, or any click on a page that cannot be edited).
  // (A peek has no address of its own to carry an anchor: the page opens at its top there.)
  const goTo = (id: string, anchor = '') =>
    peek ? peek.onOpenPage(id) : void navigate(urls.page(id, anchorOfHash(anchor)))
  useEffect(() => {
    openLink.bind((target) => {
      const found = findLink(pageLinks.data?.items ?? [], target.id, target.path)
      const dest = found?.broken ? undefined : (target.id ?? found?.target?.id)
      if (dest) {
        goTo(dest, target.anchor)
        return
      }
      // A link the report does not list yet (typed since the page was last saved) is looked up by its file
      // before it is called broken.
      if (found) {
        toast.error(t.pageLinks.broken)
        return
      }
      void pageAtPath(client, target.path).then(
        (id) => (id ? goTo(id, target.anchor) : void toast.error(t.pageLinks.broken)),
        () => void toast.error(t.pageLinks.broken),
      )
    })
  })
  // An address with `#anchor` scrolls to that heading once the page is there (and again when only the anchor
  // changes, or the same link is followed again). A heading that is not there leaves the page at its top.
  const hash = location.hash
  const hashKey = location.key
  useEffect(() => {
    const anchor = anchorOfHash(hash)
    // (A page that is come back to stands where it was left.)
    if (!editor || peek || !anchor || isRestoring()) return
    // The editor may not be on the page yet when it exists: try again on the next frames (for half a second at most).
    let frame = 0
    let tries = 0
    const tick = () => {
      if (headingAnchorsOf(editor)?.scrollTo(anchor) || ++tries >= 30) return
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [editor, peek, hash, hashKey])
  // The backlinks panel on the right; whether it is open is a choice of this browser. Below `lg` it covers the
  // page, so there it starts shut and shuts again when another page opens.
  const beside = useSyncExternalStore(subscribeBeside, isBeside)
  const [backlinksOpen, setBacklinksOpen] = useState(() => {
    // A peek has no backlinks panel; the full page has.
    if (peek || !isBeside()) return false
    try {
      return localStorage.getItem('pb.backlinks') === '1'
    } catch {
      return false
    }
  })
  const [backlinksFor, setBacklinksFor] = useState(initial.id)
  if (backlinksFor !== initial.id) {
    setBacklinksFor(initial.id)
    if (!beside) setBacklinksOpen(false)
  }
  const backlinksPresence = usePresence(backlinksOpen && !historyOpen, MS.base)
  const toggleBacklinks = () => {
    setBacklinksOpen((open) => {
      try {
        localStorage.setItem('pb.backlinks', open ? '0' : '1')
      } catch {
        // not kept
      }
      return !open
    })
  }

  // Settings opens over this page and closes back to it, and in a peek the listing around it changes its own address
  // (sort, view, filters) and keeps the peek: neither leaves this page.
  const leaves = (from: Location, to: Location) =>
    !isSettingsHop(from, to) &&
    !(peek && to.pathname === from.pathname && new URLSearchParams(to.search).get('peek') === initial.id)
  // Source text whose header does not read, if any (set once the source view exists).
  const brokenNow = useRef<() => RawSource | null>(() => null)
  // What would be gone if the page were left now, by whatever way. Unfinished source text is set aside on the way out, and
  // offered again when the page is next opened; the rest is written once more on this device. Only what cannot be kept
  // here is asked about.
  const losing = () => {
    const text = brokenNow.current()
    const gone = text !== null && !setAsideSource(ref, text).stored
    keepHere(controller)
    if (gone) return t.modes.leaveBroken
    return losesText(controller) ? t.editor.leaveNotKept : null
  }

  const page = controller.page
  // The sidebar follows the page being read: where it is now and what it is called as typed (not for a peek, which is
  // not the page being read).
  const heading = fields.title.trim()
  const { id: pageId, folder: pageFolder, path: pagePath } = page
  const pageIcon = typeof page.meta.icon === 'string' ? page.meta.icon : undefined
  const pageColor = typeof page.meta.color === 'string' ? page.meta.color : undefined
  useEffect(() => {
    if (peek) return
    const file = pagePath.slice(pagePath.lastIndexOf('/') + 1).replace(/\.md$/, '')
    publishCurrentPage({ id: pageId, folder: pageFolder, label: heading || file, icon: pageIcon, color: pageColor })
  }, [peek, pageId, pageFolder, pagePath, heading, pageIcon, pageColor])
  // Only the session of the page itself lets it go: a peek beside a listing is not the page being read.
  const isPeek = !!peek
  useEffect(() => (isPeek ? undefined : () => clearCurrentPage(pageId)), [pageId, isPeek])
  // The panel a peek is in is named by the title, as it is typed.
  const onTitle = peek?.onTitle
  useEffect(() => onTitle?.(fields.title), [onTitle, fields.title])
  // A peek leaves the window's title to the listing it is beside.
  useDocumentTitle(peek ? null : `${fields.title.trim() || t.editor.untitled} · ${t.appName}`)

  const setField = (key: 'title' | 'subtitle', value: string) => {
    setFields(live.setField(key, value))
    controller.markDirty()
    noteRich.current({ fields: true })
  }
  const setSources = (next: string[]) => {
    setFields(live.setSource(next))
    controller.markDirty()
    noteRich.current({ fields: true })
  }
  const setTags = (next: string[]) => {
    setFields(live.setTags(next))
    controller.markDirty()
    noteRich.current({ fields: true })
  }

  // The properties of the page's type live in the same draft as the title and the
  // tags: `others` holds every header key that is not a named field, and is the file's
  // until the person changes one.
  const setProps = (next: PageMeta) => {
    setFields(live.setOthers(next))
    controller.markDirty()
    noteRich.current({ fields: true })
  }
  const typeName = page.effectiveType ?? ''
  const propValues = fields.others ?? othersOf(page.meta)
  // A conflict the controller found to be the person's own action (a save of theirs was out when it landed) is settled.
  const closeConflict = () => {
    setConflictOpen(false)
    setConflict(null)
  }
  // A key of the type was renamed from the panel: the server rewrote this page's header. The header being edited gets
  // the same change (the key keeps its place) and the rewritten file becomes the base of the text, so the next save is
  // not a conflict that "keep mine" would settle by writing the old key back. The body being typed stays.
  // A header-only save of this page (the icon picker, the cover picker): every view of the header shows the saved keys
  // at once (the fields, and the header in the source view before its next keystroke is read), the header being
  // edited takes exactly those keys (and nothing else of the saved file), and the saved file becomes the base of the
  // text (as after a rename, below). What is typed is never part of that save, and stays as it is, keys of the header
  // the person changed and has not saved too.
  // Only when the action is all that changed in the file (see rebaseOnto): a change made elsewhere meanwhile is met as
  // any other is, never written over. So is a key the person changed here, not saved, to something else than the save
  // gave it: one key changed two ways is a conflict, where the person chooses, never one silently written over the other.
  useEffect(
    () =>
      onPageSaved((where, saved, change) => {
        if (where !== space || saved.id !== initial.id) return
        const others = live.fields.others
        if (others && change.kind === 'keys') {
          const before = controller.page.meta
          const both = change.keys.some((k) => !sameData(others[k], before[k]) && !sameData(others[k], saved.meta[k]))
          if (both) {
            controller.noticeExternalSave(saved.rev)
            return
          }
          const next: PageMeta = { ...others }
          for (const k of change.keys) {
            if (saved.meta[k] === undefined) delete next[k]
            else next[k] = saved.meta[k]
          }
          setFields(live.setOthers(next))
        }
        noteHeader.current()
        void controller.rebaseOnto(saved, change).then((settled) => {
          if (settled) closeConflict()
          // On the new file, the header in the source view is that file's with what the person changed.
          noteHeader.current()
        })
      }),
    [space, initial.id, live, controller],
  )
  const fieldRenamed = async (from: string, to: string) => {
    const others = live.fields.others
    if (others && from in others && !(to in others))
      setFields(live.setOthers(Object.fromEntries(Object.entries(others).map(([k, v]) => [k === from ? to : k, v]))))
    try {
      if (await controller.rebaseOnto(await client.getPage(page.id), { kind: 'rename', from, to })) closeConflict()
    } catch {
      // Not read: the next save meets the newer file and asks, as for any change made elsewhere.
    }
  }

  // --- the three ways to edit (docs/design/editor-and-frontend.md, 7.0) ---
  const wide = useSyncExternalStore(subscribeWide, isWide)
  // Source text left with a broken header last time is shown again where it was typed.
  // If the page has changed since, the person is asked first (see the notice below).
  const [rawLeft, setRawLeft] = useState(() => takeOldSource(ref))
  // A peek is rich text only, and never changes the mode the person chose for the full page.
  const [chosenMode, setChosenMode] = useState<EditMode>(() => (peek ? 'rich' : loadMode()))
  const richScroller = useRef<HTMLDivElement>(null)
  const splitGrid = useRef<HTMLDivElement>(null)
  const [splitRatio, setSplit] = useState(getSplitRatio)
  // While the bar is up the page is laid out inside what the keyboard leaves (keyboardShell.ts): the shell, the
  // scroller the page scrolls in then, and the shell's last row, which the bar is drawn in.
  const shellRef = useRef<HTMLDivElement>(null)
  const pageScroller = useRef<HTMLDivElement>(null)
  // In a phone app the page scrolls in its own box all along, not only over the keyboard, and is laid out so for its other
  // fields too (ownScroll.ts).
  const ownScroll = useScrollsItself(!inPeek && !readOnly) && !historyOpen
  useOwnScroll(pageScroller, ownScroll)
  const field = useFieldShell(shellRef, ownScroll)
  const shell = writing || field
  const [barSlot, setBarSlot] = useState<HTMLDivElement | null>(null)
  useEditBarHeight(barSlot)
  // In an app, which says when the keyboard begins to move, its bar is made before that.
  const barAhead = useBarAhead(ownScroll && barComes && chosenMode !== 'source', keyboardBar)
  useBarAheadPlace(shellRef, barSlot, barAhead && !keyboardBar)
  // In a peek the shell takes the panel's place, not the listing's.
  // Typing on a phone held sideways leaves the page two or three lines: the top bar goes away meanwhile.
  const low = useLowView() && shell
  // The format bar at the top: its tools are above the keyboard, or a field is written in there, for which it has none.
  const barAway = keyboardBar || (low && !writing)
  useKeyboardShell(shellRef, pageScroller, shell, low, peek?.frameRef, barStays)
  // In an app, and in a peek, whose panel scrolls, it is not the window that does: what is placed against the text (the
  // bubble over a selection, a link's popover) is told when it does, as the keyboard shell tells it (which does it itself
  // while on).
  const inBox = inPeek || ownScroll
  useEffect(() => {
    const el = pageScroller.current
    if (!inBox || shell || !el) return
    return forwardScroll(el)
  }, [inBox, shell])
  const sourceRef = useRef<SourceHandle>(null)
  // Side by side on a screen too narrow for it shows one side: the one the person was last in, or the source while its
  // text has a problem that only the source view can fix.
  const [narrowTo, setNarrowTo] = useState<'rich' | 'source'>('rich')
  const mode: EditMode = peek ? 'rich' : chosenMode === 'split' && !wide ? narrowTo : chosenMode
  const sv = useSourceView({
    id: initial.id,
    mode,
    live,
    controller,
    editor,
    setFields,
    richScroller,
    source: sourceRef,
    draftRef: ref,
    withHeader,
  })
  if (sv.broken) {
    if (narrowTo !== 'source') setNarrowTo('source')
  } else if (chosenMode !== 'split' && narrowTo !== chosenMode) setNarrowTo(chosenMode)
  const enterSide = (side: 'rich' | 'source') => {
    sv.settle(side)
    setNarrowTo(side)
  }
  // Two panes again: the one that was away follows the one that stayed, whose own place is kept (lib/keepPlace). At
  // once, or the scrolling of a pane that comes back would move the other, and when the new layout has been measured.
  const stayed = useRef(narrowTo)
  useEffect(() => {
    stayed.current = narrowTo
  }, [narrowTo])
  const { onSourceScroll, onRichScroll } = sv
  useEffect(() => {
    if (mode !== 'split') return
    const follow = () => (stayed.current === 'source' ? onSourceScroll() : onRichScroll())
    follow()
    const later = setTimeout(follow, 400)
    return () => clearTimeout(later)
  }, [mode, onSourceScroll, onRichScroll])
  const { noteRichChange, noteHeaderChange, settle, hasProblem, landed, brokenText } = sv
  // The session ends (the sign-in page then replaces the editor): what was typed and is not on the server must be in
  // a local draft. It is written now; when the browser cannot store it, the whole page is held in memory for the
  // sign-in page to offer.
  useEffect(
    () =>
      onSignedOut(() => {
        if (controller.persistNow() === false) rescueWhole.current()?.()
      }),
    [controller],
  )
  useEffect(() => {
    rescueWhole.current = () => {
      if (hasProblem()) return null
      try {
        const base = controller.page
        const body = live.read().body ?? controller.shownBody
        const save = buildSave(base, { ...live.fields, body: undefined }, () => base.body)
        const header = save ? headerText(save.meta) : (base.header ?? headerText(base.meta))
        const text = composeFile(header, body)
        const title = live.fields.title
        return () => rescueText({ ref, title, text })
      } catch {
        // The editor is already gone: there is nothing left to read.
        return null
      }
    }
  }, [controller, live, ref, hasProblem])
  useEffect(() => {
    brokenNow.current = brokenText
  }, [brokenText])
  useEffect(() => {
    noteRich.current = noteRichChange
    noteHeader.current = noteHeaderChange
    settleRich.bind(() => settle('rich'))
    uploadLanded.bind(landed)
    return () => {
      settleRich.bind(null)
      uploadLanded.bind(null)
    }
  }, [noteRichChange, noteHeaderChange, settle, landed, settleRich, uploadLanded])
  // Source text left unfinished on an older file of this page: take it up
  // again (in the source view, where it can be finished), or let it go.
  const [sourceKey, setSourceKey] = useState(0)
  // Source text in the view that does not read is set aside (stored, then the
  // view let go of it). False when the browser could not store it: the view
  // then keeps it, and must not be rewritten.
  const setAsideBroken = (): boolean => {
    const text = sv.brokenText()
    if (!text) return !sv.hasProblem()
    const { stored, list } = setAsideSource(ref, text)
    if (!stored) return false
    sv.parkBroken()
    setRawLeft(list)
    return true
  }
  const staleRaw = rawLeft.length > 0
  const resumeRaw = () => {
    const raw = rawLeft[0]
    if (!raw) return
    // Broken text in the view now is set aside in turn, not replaced; if the
    // browser cannot keep it, it stays in the view and nothing is taken up.
    if (!setAsideBroken()) {
      toast.error(t.modes.cannotSetAside)
      return
    }
    sv.resumeStale(raw)
    // Text left with a header in it comes back with the header.
    setWithHeader(true)
    saveMode('source')
    setRawLeft((dropOldSource(ref, raw), takeOldSource(ref)))
    setSourceKey((k) => k + 1)
    setChosenMode('source')
  }
  const dropRaw = () => {
    if (rawLeft[0]) setRawLeft(dropOldSource(ref, rawLeft[0]))
  }
  // The advanced mode: the header's YAML in the source view. Leaving it is refused while the header does not read.
  const toggleHeader = () => {
    if (withHeader && sv.canLeaveSource()) return
    setWithHeader(!withHeader)
  }
  const firstRender = useRef(true)
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    // The text is made again for the new way of showing it (the header is in it, or not).
    sourceRef.current?.setText(sv.currentText())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [withHeader])
  // Source text that does not read as a page is in no draft and on no server:
  // closing the tab asks first (the browser keeps the text for next time).
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!hasProblem() || agreed.current) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [hasProblem])
  // A draft restored on open is put into the live content by an effect above;
  // a source view built before that is brought up to date here.
  useEffect(() => {
    if (restore.kind !== 'file') sv.noteRichChange({ fields: true })
    // Once, on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const changeMode = (next: EditMode) => {
    if (next === mode) return
    if (next === 'rich' && mode !== 'rich' && sv.canLeaveSource()) {
      toast.error(t.modes.cannotLeave)
      return
    }
    setChosenMode(next)
    saveMode(next)
  }
  // The body as it stands, whichever side it was last typed on.
  const bodyNow = () => live.read().body ?? controller.shownBody

  // Put these fields and this Markdown on screen, replacing what is there.
  // `chosen`: the person picked this content themself, so unfinished source text gives way to it.
  const showContent = (f: Fields, body: string | DocJSON, chosen = false) => {
    if (!editor) return
    live.reset(f)
    setFields(f)
    const doc = typeof body === 'string' ? markdownToDoc(body) : body
    if (chosen) editor.commands.setContent(doc, { emitUpdate: false })
    else showInPlace(editor, doc)
    // After the caller has finished (it may still mark the body as edited).
    noteRich.current({ fields: true, force: chosen })
  }

  // The dialog is closed and cleared first: the controller may raise the next
  // question (both drafts stale, the file still to weigh) straight away.
  const keepMine = () => {
    setConflictOpen(false)
    setConflict(null)
    void controller.keepMine()
  }
  const useTheirs = () => {
    setConflictOpen(false)
    setConflict(null)
    controller.useTheirs((shown) => showContent(fieldsOf(shown.meta, controller.page.meta), shown.body, true))
  }

  // Another tab or device changed what the server has, and this one has nothing
  // unsaved: show it. (With something unsaved the controller stores now and the
  // person meets the conflict dialog instead.)
  useEffect(() => {
    // Source text that does not read was about the page as it was: it is set
    // aside, the page is shown as it is now, and the person is asked.
    // (When the browser cannot store it, the view keeps it and says so.)
    const park = () => {
      const had = sv.hasProblem()
      const parked = had && setAsideBroken()
      if (had && !parked) toast.warning(t.modes.changedUnderBroken, { duration: 12_000 })
      return parked
    }
    reload.bind((fresh) => {
      const parked = park()
      const found = planRestore(fresh, null, docToMarkdown, (md) => docToMarkdown(markdownToDoc(md)))
      const { restore: plan, own = null } = isNewerFormat(fresh) ? besideNewer(fresh, found) : { restore: found }
      setOwnText(own)
      if (plan.kind === 'file') showContent(fieldsOf(fresh.meta), fresh.body)
      else {
        showContent(plan.content.fields, plan.content.markdown ?? fresh.body)
        live.bodyChanged()
        if (plan.kind === 'conflict') controller.enterConflict(plan.info, false)
      }
      // At once, not after a pause: a keystroke in between would be on the old text.
      if (parked) sv.noteRichChange({ fields: true, now: true })
    })
    // The page has been read after all, and the text on screen goes on from it (SaveController, Unread).
    refused.bind(() => onRefused?.())
    wasRead.bind((fresh, plan, later) => {
      onRead?.()
      // Kept for the next time, as any page that is read.
      if (unread?.copy.opened !== undefined) keepSeen(qc, space, initial.id, fresh)
      offerOthers(
        fresh,
        others.filter((d) => d.token !== controller.keptAs),
      )
      if (plan.kind === 'file' || ('dropLocal' in plan && plan.dropLocal)) return
      const opened = fresh.draft ?? fresh
      listedAs.current = draftLabelKey(opened.meta, opened.body)
      if (later) {
        // Another window went on with the text that was on screen: this is what goes on from here.
        const { fields, doc, markdown, typed } = plan.content
        const parked = park()
        showContent(fields, doc ?? markdown ?? fresh.body)
        if (typed) live.setBodyText(markdown ?? '')
        else live.bodyChanged()
        if (parked) sv.noteRichChange({ fields: true, now: true })
      } else if (live.bodyKind() === 'none') {
        // Nobody has edited the body: it is what the text stands on by now.
        showContent(plan.content.fields, plan.content.markdown ?? fresh.body)
        live.bodyChanged()
      }
      noteHeader.current()
    })
    const key = savedMarkerKey(ref)
    const onStorage = (e: StorageEvent) => {
      if (e.key !== key) return
      const marker = parseSavedMarker(e.newValue)
      if (!marker) return
      if (marker.rev !== controller.page.rev) controller.noticeExternalSave(marker.rev)
      else controller.noticeExternalDraft(marker.draft)
    }
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener('storage', onStorage)
      reload.bind(null)
      wasRead.bind(null)
      refused.bind(null)
    }
    // showContent closes over the editor, which exists once this runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controller, ref, reload, wasRead, refused, editor])

  const move = async (folder: string) => {
    // What is typed becomes the file first; then the file moves as it is.
    await controller.commit()
    if (controller.state === 'conflict' || controller.state === 'error') {
      toast.error(t.editor.moveFailed)
      throw new Error('unsaved')
    }
    try {
      const moved = await client.movePage(page.id, folder)
      controller.adopt(moved)
      void invalidateListings(qc, space)
      toast.success(t.editor.moved(folder))
    } catch (e) {
      toast.error(t.fmt.labeled(t.editor.moveFailed, failureText(e)))
      throw e
    }
  }

  const remove = async () => {
    controller.suspend()
    try {
      await waitForSaves(space, page.id)
      await client.deletePage(page.id)
    } catch (e) {
      controller.attach()
      if (controller.hasUnsaved()) controller.markDirty()
      toast.error(t.fmt.labeled(t.editor.deleteFailed, failureText(e)))
      return
    }
    controller.discard()
    saveRawSource(ref, null)
    dropOldSource(ref)
    qc.removeQueries({ queryKey: keys.page(space, page.id) })
    void invalidateListings(qc, space)
    toast.success(t.editor.deleted)
    if (peek) peek.onClose()
    else navigate(urls.folder(page.folder), { replace: true })
  }

  // --- history ---
  // The content as the editor holds it now, in the shape of a version: the
  // file's header with the fields as typed, and the body as Markdown.
  const currentContent = (): VersionContent => {
    const f = live.fields
    // Header keys written in the source view are part of it.
    const base = controller.page
    const meta: Record<string, unknown> = {
      ...(buildSave(base, { ...f, body: undefined }, () => base.body)?.meta ?? base.meta),
    }
    for (const k of ['title', 'subtitle'] as const) {
      const v = f[k] ?? ''
      if (v === '') delete meta[k]
      else meta[k] = v
    }
    if (f.source.length) meta.source = f.source
    else delete meta.source
    if (f.tags.length) meta.tags = f.tags
    else delete meta.tags
    return { meta, body: bodyNow() }
  }

  // Going back to a version is an ordinary edit: its header fields and body are
  // put in the editor as if they had been typed, and go the usual way (draft,
  // then a new version). Nothing here talks to the server except the optional
  // save of what is there first.
  const restoreVersion = async (v: VersionContent, saveFirst: boolean, whenText: string): Promise<boolean> => {
    if (!editor) return false
    if (saveFirst) {
      await controller.commit()
      if (controller.state === 'conflict' || controller.state === 'error') {
        toast.error(t.history.restoreSaveFailed)
        return false
      }
    }
    const before = { fields: live.fields, markdown: bodyNow() }
    const put = (f: Fields, markdown: string) => {
      showContent(f, markdown, true)
      live.bodyChanged()
      controller.markDirty()
    }
    put(fieldsOf(v.meta, controller.page.meta), v.body)
    setHistoryOpen(false)
    // Undo puts back what was there, but only while the restored text is still
    // what is on screen: once the person has typed on, or left the page, there is
    // nothing this button may replace.
    const restored = { fields: live.fields, markdown: bodyNow() }
    const sameTags = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])
    toast(t.history.restored(whenText), {
      duration: 12_000,
      action: {
        label: t.history.undoRestore,
        onClick: () => {
          const f = live.fields
          const untouched =
            !editor.isDestroyed &&
            f.title === restored.fields.title &&
            f.subtitle === restored.fields.subtitle &&
            sameTags(f.source, restored.fields.source) &&
            sameTags(f.tags, restored.fields.tags) &&
            f.others === restored.fields.others &&
            bodyNow() === restored.markdown
          if (!untouched) {
            toast.info(t.history.undoTooLate)
            return
          }
          put(before.fields, before.markdown)
          toast.success(t.history.undone)
        },
      },
    })
    return true
  }

  // The body as plain text, for the page menu's count: what is typed in the source view is brought into the rich
  // editor first, and the title and the header are not part of it.
  const readBodyText = () => {
    settleRich.call()
    return editor ? editor.state.doc.textBetween(0, editor.state.doc.content.size, '\n', '\n') : ''
  }

  // The body as Markdown, what is typed in the source view too: what is sent to another app.
  const readMarkdown = () => {
    settleRich.call()
    return bodyNow()
  }

  // --- the cover ---
  // As the header being edited has it (the source view's header too), else as the file has it.
  const coverAddress = coverOf(fields.others ?? page.meta)
  const coverSrc = coverAddress ? addressToUrl(space, page.folder, coverAddress) : ''
  const ownIcon = typeof page.meta.icon === 'string' ? page.meta.icon : undefined
  const headIcon = usePageStyle(!!page.effectiveType && !ownIcon)({
    icon: ownIcon,
    effectiveType: page.effectiveType,
  }).icon
  const ops = useFileOps()
  const openIcon = () =>
    ops?.setStyle({
      kind: 'page',
      id: initial.id,
      folder: page.folder,
      label: fields.title.trim() || t.editor.titlePlaceholder,
    })
  const coverFile = coverAddress ? resolveAddress(coverAddress, page.folder) : null
  const [coverOpen, setCoverOpen] = useState(false)
  const [coverImages, setCoverImages] = useState<PageImage[]>([])
  const openCover = () => {
    // The pictures of the page as it is now, typed in the source view too.
    settleRich.call()
    setCoverImages(editor ? pageImages(editor.state.doc, controller.page.folder) : [])
    setCoverOpen(true)
  }
  // A save of the header alone (see saveCover): what is typed is not part of it, and stays.
  const chooseCover = async (address: string) => {
    await saveCover(client, space, page.id, address)
    void invalidateListings(qc, space)
  }
  const removeCover = () =>
    void chooseCover('').catch((e: unknown) => toast.error(t.fmt.labeled(t.cover.saveFailed, failureText(e))))
  // The banner coming or going moves the text under it: the caret of someone typing stays in view.
  const hadCover = useRef(coverAddress !== '')
  useLayoutEffect(() => {
    const has = coverAddress !== ''
    if (hadCover.current === has) return
    hadCover.current = has
    if (editor && !editor.isDestroyed && editor.isFocused) editor.commands.scrollIntoView()
  }, [coverAddress, editor])

  // --- the width ---
  // The page's own, as the header being edited has it (the source view's too), else as the file has it; else the person's
  // default. Read in the render, so the column is right at the first paint and follows the header as it is typed.
  const ownWidth = pageWidthOf(fields.others ?? page.meta)
  const defaultWidth = useDefaultWidth()
  const width = ownWidth ?? defaultWidth
  // A save of the header alone (see savePageWidth), so it is a commit of the page, in its history and undone from there.
  const chooseWidth = (next: PageWidth | null) =>
    void savePageWidth(client, space, page.id, next).catch((e: unknown) =>
      toast.error(t.fmt.labeled(t.pageWidth.saveFailed, failureText(e))),
    )

  // What fades under which bar (bars.css): the lowest of those that stand over what scrolls has the fade.
  const formatBar = !readOnly && !touchPhone ? editor : null
  const sourceStrip = manage && !readOnly
  const underBar =
    historyOpen || (mode === 'source' ? sourceStrip : mode === 'split' || (formatBar && !barAway))
      ? underNothing
      : mode === 'source'
        ? underSource
        : undefined

  // --- motion ---
  // Another way of looking at the page fades in: the history over the editor and back, and the pane a change of mode
  // brings. Nothing is made anew for it, and the focus stays where it is.
  const editorPane = useRef<HTMLDivElement>(null)
  const sourcePane = useRef<HTMLDivElement>(null)
  const view = useRef({ mode, historyOpen })
  useLayoutEffect(() => {
    const was = view.current
    view.current = { mode, historyOpen }
    let shown: Element | null | undefined
    if (was.historyOpen !== historyOpen)
      // (On a phone it is a page: it slides, or is simply there after a swipe that the browser has drawn.)
      shown = phone && drawnNow() ? null : historyOpen ? editorPane.current?.previousElementSibling : editorPane.current
    else if (was.mode !== mode)
      shown = was.mode === 'rich' ? sourcePane.current : was.mode === 'source' ? richScroller.current : null
    if (shown) arrive([shown])
  }, [mode, historyOpen, phone, richScroller])
  // Where the text is, as the page shows it: calmer than what it is.
  const {
    shown: shownSave,
    retrying,
    trying,
    ask,
  } = useAskedRetry(snapshot, controller.keptHere || !controller.hasUnsaved())
  const [mergeReads] = useState(() => ({
    history: (limit: number) => client.history(initial.id, { limit }),
    spaces: () => api.spaces(),
    session: () => api.session(),
  }))
  const saidAway = useSaidAway()
  // Not over the text while the top bar is away: it is said when the bar is back.
  const {
    show: showMerge,
    savedOn,
    ...merged
  } = useMergeNews(
    low || saidAway || sv.broken || shownSave.state === 'error' || shownSave.state === 'conflict',
    space,
    mergeReads,
  )
  useEffect(() => {
    mergeShown.bind(showMerge)
    savedOnMerge.bind(savedOn)
    return () => {
      mergeShown.bind(null)
      savedOnMerge.bind(null)
    }
  }, [mergeShown, showMerge, savedOnMerge, savedOn])
  const saveState = {
    snapshot: shownSave,
    draftSafe: !controller.hasUnsaved(),
    kept: controller.keptHere,
    savedAt: controller.savedAt,
    device: onDevice,
    headerBroken: sv.broken,
    retrying,
    trying,
    merge: merged.news,
  }
  // The person's text that a page of a newer version is without: what is on screen where it became one under their hands.
  const typedHere = controller.hasUnsaved() || snapshot.state === 'error' || snapshot.state === 'conflict'
  const ownNow = !newer
    ? null
    : typedHere
      ? () => wholeText(page, fields, readMarkdown())
      : ownText &&
        (() => wholeText(page, ownText.fields, ownText.doc ? docToMarkdown(ownText.doc) : (ownText.markdown ?? '')))
  // (The row at the top offers it: components/OfflineBar.)
  useNewerText(lost ? null : ownNow || null)
  const saveIcon = readOnly ? null : (
    <SaveIndicator
      {...saveState}
      onRetry={() => {
        ask()
        void controller.retry()
      }}
      onOpenConflict={() => setConflictOpen(true)}
      onReading={merged.onReading}
    />
  )
  // Not safe yet: a failure, a conflict, or still on its way.
  const unsafe = sv.broken || (shownSave.state !== 'saved' && shownSave.state !== 'drafted')

  // "Save version" has something to do when there is text or a draft that is
  // not the file yet, and the request is not already out.
  const canSave =
    snapshot.state === 'dirty' ||
    snapshot.state === 'drafted' ||
    (snapshot.state === 'error' && !isUnauthenticated(snapshot.error))
  return (
    <>
      {pickers.inputs}
      {/* The page's shell. As it is, it is only the column of the page; with the keyboard up it is fixed, as tall as
          what is in view, and the page scrolls in the div below the top bar (keyboardShell.ts). */}
      <div
        ref={shellRef}
        data-editor-shell
        data-low={low || undefined}
        data-own-scroll={ownScroll || undefined}
        className={`group/shell flex flex-col ${ownScroll ? 'h-dvh flex-none print:h-auto' : 'flex-1'} ${peek ? 'min-h-0' : ''} data-[keyboard-shell]:fixed data-[keyboard-shell]:top-(--kb-top) data-[keyboard-shell]:scroll-mt-(--kb-top) data-[keyboard-shell]:left-(--kb-left) data-[keyboard-shell]:z-40 data-[keyboard-shell]:h-[calc(var(--vvh)-var(--kb-top)+var(--kb-more,0px))] data-[keyboard-shell]:w-(--kb-width) data-[keyboard-shell]:bg-background`}
      >
        {!readOnly && <SaveNews {...saveState} />}
        {/* What the bar says that must not go unseen: that the text is not saved yet, or that nothing gets through. */}
        {low && unsafe && (
          <div
            data-slot="low-status"
            className={cn(
              'absolute right-[max(var(--bar-side),var(--safe-right),var(--corner))] z-30 flex items-center rounded-full bg-(--bar-ground) shadow-(--bar-shadow) motion-safe:animate-in motion-safe:fade-in motion-safe:duration-fast motion-safe:ease-out',
              // (Below the format bar, where that is what is at the top.)
              keyboardBar || readOnly ? 'top-[calc(var(--app-top)+0.25rem)]' : 'top-[calc(var(--app-top)+3.25rem)]',
            )}
          >
            {saveIcon}
          </div>
        )}
        <TopBar
          variant={peek ? 'panel' : 'page'}
          under={underBar}
          up={page.folder ? urls.folder(page.folder) : urls.home()}
          onBack={historyOpen ? () => setHistoryOpen(false) : undefined}
          actions={
            <>
              {/* A peek's name is in the page: its save state starts the actions. */}
              {peek && saveIcon && <BarGroup>{saveIcon}</BarGroup>}
              <PageActions
                id={page.id}
                readOnly={readOnly}
                why={newer ? t.permissions.newerFormat : undefined}
                versions={versions}
                over={historyOpen}
                bell={
                  remindAvailable && (
                    <ReminderBell
                      onOpen={() => setRemindOpen(true)}
                      className={`${topBarButton} max-md:hidden ${hideFrom[FOLD.extras]}`}
                    />
                  )
                }
                mode={mode}
                wide={wide}
                onMode={peek ? undefined : changeMode}
                backlinksOpen={backlinksOpen}
                onBacklinks={peek ? undefined : toggleBacklinks}
                onHistory={openHistory}
                onNearHistory={() => void readAhead(loadHistory)}
                canSave={canSave}
                onSave={() => void controller.commit()}
                onShare={canShare ? () => setShareOpen(true) : undefined}
                menu={
                  <PageMenu
                    page={page.id}
                    folder={page.folder}
                    title={fields.title.trim() || t.editor.titlePlaceholder}
                    updated={page.updated}
                    created={typeof page.meta.created === 'string' ? page.meta.created : undefined}
                    readOnly={headerFixed || !versions}
                    canErase={erase}
                    canMove={newer ? canWrite : undefined}
                    canSave={canSave}
                    backlinksOpen={backlinksOpen}
                    peek={peek}
                    readText={readBodyText}
                    cover={coverAddress !== ''}
                    onCover={openCover}
                    onRemoveCover={removeCover}
                    width={ownWidth}
                    onWidth={chooseWidth}
                    onHistory={openHistory}
                    onBacklinks={peek ? undefined : toggleBacklinks}
                    onRemind={remindAvailable ? () => setRemindOpen(true) : undefined}
                    onShare={sharable ? () => setShareOpen(true) : undefined}
                    onSave={() => void controller.commit()}
                    onMove={() => setMoveOpen(true)}
                    onDelete={() => setDeleteOpen(true)}
                  />
                }
              />
            </>
          }
        >
          {peek ? (
            <PeekControls frame={peek} id={initial.id} />
          ) : phone ? (
            // A narrow window has no path (the menu goes to the folder), and the bar has the page's name once the big one is gone.
            <BarPageTitle
              away={mode === 'source'}
              of={titleRef}
              // The tools are out of sight, and cover nothing, while the keyboard has a bar of its own.
              under={keyboardBar ? null : toolbar}
              within={keyboardBar ? pageScroller : null}
              text={fields.title.trim() || t.editor.untitled}
              end={saveIcon}
            />
          ) : (
            <>
              <Breadcrumbs folder={page.folder} currentLast={false} />
              {/* Room for what its tap area reaches past it, or a full bar counts as too full. */}
              {saveIcon && <span className="flex shrink-0 pointer-coarse:mr-1">{saveIcon}</span>}
            </>
          )}
        </TopBar>
        <UnderBar />
        <Reveal edge open={lost} className="shrink-0">
          {lost && <LostBar text={controller.hasUnsaved() || snapshot.state === 'error' ? readBodyText : null} />}
        </Reveal>

        {/* On a wide screen the backlinks stand to the right of the page and make room for themselves. */}
        <div
          ref={pageScroller}
          data-keyboard-scroller
          // In a peek the page scrolls here, and takes the focus so the keyboard scrolls it (a page that cannot be
          // typed in has nothing else to take it).
          tabIndex={peek ? 0 : undefined}
          role={peek ? 'region' : undefined}
          aria-label={peek ? t.peek.page : undefined}
          className={`${peek ? '@container/main flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain' : ''} ${ownScroll ? ownScroller(mode === 'rich') : ''} group-data-[keyboard-shell]/shell:min-h-0 group-data-[keyboard-shell]/shell:flex-1 group-data-[keyboard-shell]/shell:overflow-y-auto group-data-[keyboard-shell]/shell:overscroll-contain ${backlinksOpen && !historyOpen ? 'lg:pr-80' : ''}`}
        >
          <PageWithin open={historyOpen} />
          {historyOpen && (
            <HistoryMode
              waiting={<HistorySkeleton />}
              space={space}
              pageId={page.id}
              folder={page.folder}
              getCurrent={currentContent}
              saveState={snapshot.state}
              onClose={() => setHistoryOpen(false)}
              onRestore={restoreVersion}
              readOnly={headerFixed || !versions}
            />
          )}

          {/* Under the history view the editor stays as it is (so does everything typed
          in it), hidden and out of reach of the keyboard. */}
          <div
            ref={editorPane}
            className={
              historyOpen
                ? 'hidden'
                : mode === 'rich'
                  ? 'flex flex-1 flex-col'
                  : `flex ${peek ? 'h-[calc(100dvh-var(--topbar-h))]' : 'h-[calc(100dvh-var(--topbar-h)-var(--bottom-inset))]'} flex-col group-data-[keyboard-shell]/shell:h-full`
            }
            // As tall as the screen: the page adds nothing under it (AppShell).
            data-full-height={!peek && !historyOpen && mode !== 'rich' ? '' : undefined}
            inert={historyOpen}
          >
            <Reveal edge open={mode !== 'rich' && !!sv.problem} className="shrink-0">
              {sv.problem && (
                <div role="alert" className="border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-sm">
                  <span className="font-medium text-destructive">
                    {t.fmt.labeled(t.modes.problemAt(sv.problem.line), t.modes.problem[sv.problem.code])}
                  </span>
                  {sv.problem.code === 'bad_yaml' && (
                    <span className="ml-2 font-mono text-xs text-muted-foreground">{sv.problem.message}</span>
                  )}
                  <span className="ml-2 text-muted-foreground">{t.modes.problemHelp}</span>
                  <button type="button" className="ml-2 underline underline-offset-4" onClick={sv.discardBroken}>
                    {t.modes.discardBroken}
                  </button>
                </div>
              )}
            </Reveal>
            <Reveal edge open={staleRaw} className="shrink-0">
              <div role="status" className="border-b border-warning/30 bg-warning/10 px-4 py-2 text-sm">
                <span>{t.modes.staleRaw}</span>
                {/* Source text is finished in the source view, which only the full page has. */}
                {peek ? (
                  <button type="button" className="ml-2 underline underline-offset-4" onClick={() => peek.onExpand()}>
                    {t.peek.openFull}
                  </button>
                ) : (
                  <>
                    <button type="button" className="ml-2 underline underline-offset-4" onClick={resumeRaw}>
                      {t.modes.staleRawResume}
                    </button>
                    <button type="button" className="ml-2 underline underline-offset-4" onClick={dropRaw}>
                      {t.modes.staleRawDrop}
                    </button>
                  </>
                )}
              </div>
            </Reveal>
            <div
              ref={splitGrid}
              style={mode === 'split' ? ({ '--split': splitRatio } as CSSProperties) : undefined}
              className={
                mode === 'rich'
                  ? 'flex flex-1 flex-col'
                  : `grid min-h-0 flex-1 ${mode === 'split' ? SPLIT_GRID : 'grid-cols-1'}`
              }
            >
              {mode !== 'rich' && (
                <div
                  ref={sourcePane}
                  className={`flex min-h-0 min-w-0 flex-col ${sourceColumn(width)}`}
                  onPointerDownCapture={() => enterSide('source')}
                  onFocusCapture={() => enterSide('source')}
                >
                  {manage && !readOnly && (
                    <BarStrip under={underSource} className={`relative z-10 ${editorStrip}`}>
                      <label className={`${editorBar} flex items-center gap-2 px-3 text-xs text-muted-foreground`}>
                        <Checkbox data-slot="source-header-toggle" checked={withHeader} onChange={toggleHeader} />
                        {t.modes.withHeader}
                      </label>
                    </BarStrip>
                  )}
                  <SourceEditor
                    waiting={<SourceSkeleton width={width} />}
                    key={sourceKey}
                    ref={sourceRef}
                    getInitialText={sv.currentText}
                    onChange={sv.onSourceChange}
                    onScroll={onSourceScroll}
                    problemLine={sv.problem?.line ?? null}
                    label={t.modes.sourceLabel}
                    className="pointer-coarse:isolate min-h-0 flex-1"
                    readOnly={readOnly}
                  />
                </div>
              )}
              {mode === 'split' && <SplitDivider gridRef={splitGrid} ratio={splitRatio} onCommit={setSplit} />}
              <div
                ref={richScroller}
                onScroll={mode === 'split' ? onRichScroll : undefined}
                onPointerDownCapture={mode === 'split' ? () => enterSide('rich') : undefined}
                onFocusCapture={mode === 'split' ? () => enterSide('rich') : undefined}
                // While the source text does not read as a page the editor side cannot
                // follow it, so it is out of reach: an edit there would be on old text.
                inert={mode === 'split' && sv.broken}
                className={
                  mode === 'source'
                    ? 'hidden'
                    : mode === 'split'
                      ? // (`relative`: what is placed inside must not make the window scroll.)
                        `relative min-h-0 min-w-0 overflow-y-auto border-l [--clear-l:0px] ${sv.broken ? 'opacity-50' : ''}`
                      : 'flex flex-1 flex-col'
                }
              >
                {/* While the bar is up it is out of sight but keeps its room: taken out, the text under it would jump up
                    as the keyboard opens and down again as it closes. */}
                {formatBar && (
                  <BarStrip
                    ref={setToolbar}
                    under={mode === 'split' ? underPane : inBox ? underPanel : underPage}
                    className={`${editorStrip} sticky z-20 bg-background/90 backdrop-blur ${mode === 'split' || inBox ? 'top-0' : 'top-(--topbar-h) group-data-[keyboard-shell]/shell:top-0'}`}
                    data-away={barAway || undefined}
                  >
                    <div className={editorToolbarColumn(width)}>
                      <EditorToolbar editor={editor} pickers={pickers} held={writing} away={barAway} />
                    </div>
                  </BarStrip>
                )}

                <Reveal edge open={!!coverSrc} className="shrink-0">
                  {coverSrc && (
                    <div data-stands="same" data-same={coverKey(coverSrc)}>
                      <CoverBanner
                        src={coverSrc}
                        peek={inPeek}
                        write={!headerFixed}
                        onChange={openCover}
                        onRemove={removeCover}
                      />
                    </div>
                  )}
                </Reveal>
                <div className={`group/title ${editorColumn(width)}`}>
                  <TitleRow
                    id={initial.id}
                    onIcon={canWrite && !headerFixed && ops && !headIcon ? openIcon : undefined}
                    onCover={!headerFixed && !coverAddress ? openCover : undefined}
                  />
                  {/* The icon stands on the title's first line, before it. */}
                  <div
                    className="flex items-start gap-2"
                    data-stands="same"
                    data-same={headKey(fields.title, headIcon)}
                  >
                    <PageHeaderIcon
                      id={initial.id}
                      folder={page.folder}
                      label={fields.title.trim() || t.editor.titlePlaceholder}
                      icon={typeof page.meta.icon === 'string' ? page.meta.icon : undefined}
                      color={typeof page.meta.color === 'string' ? page.meta.color : undefined}
                      effectiveType={page.effectiveType}
                    />
                    <div className="min-w-0 flex-1">
                      <AutoTextarea
                        ref={titleRef}
                        value={fields.title}
                        readOnly={readOnly || byPage?.editTitle === false}
                        onChange={(v) => setField('title', v)}
                        onEnter={() => subtitleRef.current?.focus()}
                        placeholder={t.editor.titlePlaceholder}
                        label={t.editor.titlePlaceholder}
                        className="pb-title"
                      />
                    </div>
                  </div>
                  {(!headerFixed || fields.subtitle !== '') && (
                    <div data-stands="same" data-same={subtitleKey(initial)} className="mt-1">
                      <AutoTextarea
                        ref={subtitleRef}
                        value={fields.subtitle}
                        readOnly={headerFixed}
                        onChange={(v) => setField('subtitle', v)}
                        onEnter={() => editor?.commands.focus('start')}
                        placeholder={t.editor.subtitlePlaceholder}
                        label={t.editor.subtitlePlaceholder}
                        className="pb-subtitle"
                      />
                    </div>
                  )}
                  <div className="mt-4 mb-6 flex flex-col gap-2" data-stands="same" data-same={fieldsKey(initial)}>
                    <TagsEditor
                      tags={fields.tags}
                      onChange={setTags}
                      suggestions={tags.data?.tags ?? []}
                      readOnly={headerFixed}
                    />
                    <SourcesEditor
                      sources={fields.source}
                      onChange={setSources}
                      used={sourceList.data?.sources ?? []}
                      presets={presets}
                      chosen={appearance.data?.sourcePresets != null}
                      readOnly={headerFixed}
                    />
                    <SystemFields
                      id={initial.id}
                      created={typeof page.meta.created === 'string' ? page.meta.created : undefined}
                    />
                    {/* Clipped only while it closes: the suggestions of a field reach below the panel. */}
                    <Reveal open={typeName !== ''} className="[&:not([inert])>div]:overflow-visible">
                      {typeName !== '' && (
                        <PropertyPanel
                          waiting={PANEL_WAITING}
                          typeName={typeName}
                          values={propValues}
                          onChange={setProps}
                          readOnly={headerFixed}
                          onFieldRenamed={(from, to) => void fieldRenamed(from, to)}
                        />
                      )}
                    </Reveal>
                    {remindAvailable && (
                      <PageReminder
                        page={initial.id}
                        typeName={typeName}
                        values={propValues}
                        open={remindOpen}
                        onOpenChange={setRemindOpen}
                      />
                    )}
                  </div>
                  {editor && (
                    <>
                      {/* What Tiptap floats over the text (the bubble over a selection, a link's and an image's popover)
                          is a child of this box: placed in it, it scrolls with the text whatever it is that scrolls. */}
                      <div data-stands="same" data-same={textKey(initial)} className="relative">
                        <PageText editor={editor} className="relative" />
                      </div>
                      {!readOnly && (
                        <>
                          <SelectionBubble editor={editor} bar={writing} />
                          <PageLinkPicker
                            editor={editor}
                            space={space}
                            pageId={initial.id}
                            getFolder={() => controller.page.folder}
                          />
                          <LinkPopover editor={editor} />
                          <ImagePopover editor={editor} />
                          <TableControls editor={editor} />
                          <EditorTools
                            editor={editor}
                            bar={keyboardBar || barAhead ? barSlot : null}
                            ahead={!keyboardBar}
                            shell={writing}
                            pickers={pickers}
                          />
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
        {/* The bar above the keyboard, and what opens over it, in the flow at the end of the shell. Made ahead
            (`data-ahead`) it takes no room and is not seen, and is as large in it as it will be. */}
        <div
          ref={setBarSlot}
          data-bar-slot
          data-ahead={(barAhead && !keyboardBar) || undefined}
          className="shrink-0 empty:hidden data-ahead:invisible data-ahead:h-0 data-ahead:overflow-clip data-ahead:[--view-under:0px] group-data-[moving]/shell:z-40"
        />
      </div>

      {backlinksPresence.mounted && (
        <BacklinksPanel
          pageId={initial.id}
          onClose={toggleBacklinks}
          overlay={!beside}
          leaving={backlinksPresence.leaving}
          unread={(retry) => (
            <BacklinksFrame onClose={toggleBacklinks} overlay={!beside} leaving={backlinksPresence.leaving}>
              <ErrorState message={tcn.part} error={null} onRetry={retry} />
            </BacklinksFrame>
          )}
        />
      )}

      {/* (Source text that cannot be set aside is known only by trying to: then the question comes all the same.) */}
      <LeaveQuestion asks={losesText(controller)} lost={losing} leaves={leaves} agreed={agreed} />
      {conflict && (
        <ConflictDialog
          open={conflictOpen && !newer}
          onOpenChange={setConflictOpen}
          info={conflict}
          onKeepMine={keepMine}
          onUseTheirs={useTheirs}
        />
      )}
      {shared && !lost && (
        <PageShareDialog
          copy={() => ({
            space,
            page: initial.id,
            title: fields.title.trim(),
            readMarkdown,
            unsaved: canSave,
            files: sendsFiles() ? pageAttachments(readMarkdown(), space, page.folder) : [],
            sheetPdf: sharesPdf() && !peek,
            onPrint: () => void navigate(urls.print(page.id)),
          })}
          open={shareOpen}
          onOpenChange={setShareOpen}
          space={shared}
          page={initial.id}
          title={fields.title.trim() || t.editor.untitled}
        />
      )}
      {!headerFixed && (
        <CoverDialog
          open={coverOpen}
          onOpenChange={setCoverOpen}
          space={space}
          current={coverFile?.kind === 'file' ? coverFile.path : ''}
          hasCover={coverAddress !== ''}
          images={coverImages}
          upload={(blob, name) => client.uploadAsset(initial.id, blob, name)}
          getMaxUpload={getMaxUpload}
          rule={types.rule}
          onTypesRefused={types.onTypesRefused}
          choose={chooseCover}
        />
      )}
      {!headerFixed && (
        <MovePageDialog
          open={moveOpen}
          onOpenChange={setMoveOpen}
          current={page.folder}
          folders={(tree.data?.folders ?? []).map((f) => f.path)}
          onMove={move}
        />
      )}
      <AlertDialog open={deleteOpen && erase} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.delete.title}</AlertDialogTitle>
            <AlertDialogDescription>
              {t.fmt.quoted(fields.title.trim() || t.editor.untitled, t.delete.description)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.delete.cancel}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void remove()}>
              {t.delete.confirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
