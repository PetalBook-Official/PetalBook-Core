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
import { useBlocker, useLocation, useNavigate } from 'react-router'
import { isSettingsHop } from '@/components/settings/useSettings'
import { useQueryClient } from '@tanstack/react-query'
import { useEditor } from '@tiptap/react'
import { Code, Columns2, History, ImagePlus, Link2, Lock, Save, Type } from 'lucide-react'
import { toast } from 'sonner'
import { api, isUnauthenticated, onSignedOut, type SpaceApi } from '@/api/client'
import { connection } from '@/api/exchange'
import { rescueText } from '@/lib/rescuedText'
import { useAsksToLeave } from '@/lib/layers'
import { isRestoring } from '@/lib/navPlaces'
import { isAsking, onMayLeave } from '@/lib/leaving'
import { MS } from '@/lib/motion'
import { clearCurrentPage, publishCurrentPage } from '@/lib/currentPage'
import { getSplitRatio } from '@/lib/editPrefs'
import { editorBar, SPLIT_GRID, SplitDivider } from './SplitDivider'
import { composeFile, headerText } from '@/source/fileText'
import {
  draftLabelKey,
  invalidateDraftLabels,
  invalidateListings,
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
import { docToMarkdown, markdownToDoc } from '@/markdown'
import { planRestore, type Content } from '@/editor/draftRestore'
import {
  draftRefFor,
  draftStoreFor,
  loadDraft,
  parseSavedMarker,
  savedMarkerKey,
  type StoredDraft,
} from '@/editor/draftStore'
import { offer } from '@/editor/keptDrafts'
import { LateBound } from '@/editor/lateBound'
import { LiveDraft } from '@/editor/liveDraft'
import {
  buildSave,
  fieldsOf,
  othersOf,
  SaveController,
  sameData,
  waitForSaves,
  type ConflictInfo,
  notSafe,
  type Fields,
  type Merge,
} from '@/editor/saveController'
import { showInPlace } from '@/editor/showInPlace'
import type { SourceHandle } from '@/source/SourceEditor'
import {
  dropOldSource,
  loadMode,
  saveMode,
  saveRawSource,
  setAsideSource,
  takeOldSource,
  useSourceView,
  type EditMode,
  type RawSource,
} from '@/source/useSourceView'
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { HistorySkeleton, SourceSkeleton } from '@/components/skeletons'
import { arrive } from '@/components/ui/arrive'
import { Reveal } from '@/components/ui/motion'
import { chunk } from '@/lib/chunk'
import { setEditableQuietly } from '@/components/editor/editable'
import { Breadcrumbs } from '@/components/files/Breadcrumbs'
import { StarButton } from '@/components/favorites/StarButton'
import { PageReminder, ReminderBell } from '@/components/todos/PageReminder'
import { useTodosAvailable } from '@/components/todos/useTodosAvailable'
import { BarGroup, BarStrip } from '@/components/layout/BarStrip'
import { BarChoice } from '@/components/layout/BarChoice'
import { TopBar } from '@/components/layout/TopBar'
import { BarPageTitle } from '@/components/layout/BarPageTitle'
import { FOLD, hideBefore, hideFrom, squareFrom } from '@/components/layout/topBarFold'
import { topBarButton, topBarStatus, topBarTextButton } from '@/components/layout/topBarStyles'
import { AutoTextarea } from '@/components/editor/AutoTextarea'
import { ImagePopover, LinkPopover, SelectionBubble } from '@/components/editor/BubbleToolbar'
import { ConflictDialog } from '@/components/editor/ConflictDialog'
import { EditorTools } from '@/components/editor/EditorTools'
import type { Under } from '@/lib/scrolledUnder'
import { useIsMobile, useTouchPhone } from '@/hooks/use-mobile'
import { cn } from '@/lib/utils'
import { useLowView } from '@/hooks/use-visual-viewport'
import { useBarPlace } from '@/components/editor/barPlace'
import { useFilePickers } from '@/components/editor/useFilePickers'
import { forwardScroll, useKeyboardShell } from '@/components/editor/keyboardShell'
import { ownScroller, useFieldShell, useOwnScroll, useScrollsItself } from '@/components/editor/ownScroll'
import type { EditorFrame } from '@/components/editor/editorFrame'
import { PageMenu } from '@/components/editor/PageMenu'
import { CoverBanner } from '@/components/editor/CoverBanner'
import { CoverDialog } from '@/components/editor/CoverDialog'
import { coverOf, pageImages, saveCover, type PageImage } from '@/components/editor/cover'
import { PeekControls } from '@/components/peek/PeekControls'
import { EditorToolbar } from '@/components/editor/EditorToolbar'
import { TableControls } from '@/components/editor/table/TableControls'
import { MovePageDialog } from '@/components/editor/MovePageDialog'
import { createPageExtensions } from '@/components/editor/pageExtensions'
import { headingAnchorsOf } from '@/components/editor/headingAnchors'
import { findLink, LinkReport, pageLinksOf, type PageLinkTarget } from '@/components/editor/pageLinks'
import { anchorOfHash } from '@/lib/anchors'
import { PageLinkPicker } from '@/components/editor/PageLinkPicker'
import { SaveIndicator, SaveNews, useSaidAway } from '@/components/editor/SaveIndicator'
import { useAskedRetry } from '@/components/editor/useCalmSave'
import { useMergeNews } from '@/components/editor/mergeNews'
import { TagsEditor } from '@/components/editor/TagsEditor'
import { PageHeaderIcon } from '@/components/icons/PageHeaderIcon'
import { coverKey, headKey } from '@/components/editor/PageHead'
import { PageText } from '@/components/editor/PageText'
import { PANEL_WAITING, PropertyPanel } from '@/components/editor/propertyPanelPart'
import { fieldsKey, subtitleKey, textKey } from '@/components/editor/stillPage'
import type { StillTap } from '@/components/editor/stillTap'
import { usePageStyle } from '@/lib/icons/useStyles'
import { SystemFields } from '@/components/editor/SystemFields'
import { SourcesEditor } from '@/components/editor/SourceEditor'
import { DEFAULT_SOURCES } from '@/lib/sources'
import { useMaxUpload } from '@/components/editor/useMaxUpload'
import { failureText } from '@/lib/failure'
import { readAhead } from '@/lib/staleChunk'
import { isStorageCause, STORAGE_BUDGET_PATH } from '@/lib/storageCause'
import { tp } from '@/i18n/pressure'
import { addressToUrl, resolveAddress } from '@/lib/fileAddress'
import { noteWrote, wroteKey } from '@/lib/homePrefs'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { onPageSaved } from '@/lib/pageEvents'
import { pageWidthOf, useDefaultWidth, type PageWidth } from '@/lib/pageWidth'
import { savePageWidth } from '@/components/editor/width'
import { getUploadOriginal } from '@/lib/uploadPrefs'
import { LostAccess } from '@/components/sharing/lostAccess'
import { LostBar } from '@/components/sharing/LostBar'
import { ShareButton, useCanShare } from '@/components/sharing/ShareButton'
import { PageShareDialog } from '@/components/sharing/PageShareDialog'
import { t } from '@/i18n'
import { Checkbox } from '@/components/ui/checkbox'
import { inPlace } from '@/lib/place'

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

// What that question says. `lost`: source text that does not read and could not be stored.
function leaveMessage(c: SaveController, lost: boolean): string {
  if (lost) return t.modes.leaveBroken
  if (!c.keptHere && c.hasUnsaved()) return t.editor.leaveNotKept
  return c.state === 'conflict' ? t.editor.leaveConflict : inPlace(t.editor.leaveUnsaved, t.local.leaveUnsaved)
}

function ModeSwitch({ mode, wide, onChange }: { mode: EditMode; wide: boolean; onChange: (m: EditMode) => void }) {
  const modes = [
    ['rich', t.modes.rich, Type],
    ['source', t.modes.source, Code],
    ...(wide ? [['split', t.modes.split, Columns2] as const] : []),
  ] as const
  const Current = modes.find(([m]) => m === mode)?.[2] ?? Type
  return (
    <>
      {/* Like the list's view switch: one button per mode where the top bar is wide enough, one button that opens the
          same choices where it is narrow. */}
      <BarChoice
        label={t.modes.label}
        value={mode}
        options={modes.map(([value, label, icon]) => ({ value, label, icon }))}
        onChange={onChange}
        className={hideFrom[FOLD.switches]}
      />
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={t.modes.label}
          title={t.modes.label}
          className={`${topBarButton} ${hideBefore[FOLD.switches]}`}
        >
          <Current className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-40">
          <DropdownMenuRadioGroup value={mode} onValueChange={(v) => onChange(v as EditMode)}>
            {modes.map(([m, label, Icon]) => (
              <DropdownMenuRadioItem key={m} value={m}>
                <Icon />
                {label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

// Leaving the editor commits what was typed, which can take a moment. A slow
// one gets a notice that does not block anything (the list refreshes by itself
// when the file is written); one that fails says where the text is. `rescue`, when the browser could not keep the
// text, shows it to the person: the editor that had it is gone.
function watchLeave(done: Promise<void>, c: SaveController, id: string, rescue: (() => void) | null) {
  // Nothing was typed, or nothing is out: nothing to watch. A leave held by a header-only save is out too.
  if (c.state !== 'storing' && c.state !== 'committing' && !c.held) {
    if (c.hasUnsaved()) rescue?.()
    return
  }
  const toastId = `leave-${id}`
  const slow = setTimeout(() => toast.loading(t.editor.leaving, { id: toastId }), 700)
  void done.finally(() => {
    clearTimeout(slow)
    toast.dismiss(toastId)
    const err = c.getSnapshot().error
    if (rescue && c.hasUnsaved()) return rescue()
    if (c.state === 'error') {
      // Text that never reached the server is in this browser; a draft that did
      // is the server's to write to the file.
      if (c.hasUnsaved())
        toast.error(
          isUnauthenticated(err) ? t.editor.leaveSignedOut : inPlace(t.editor.leaveFailed, t.local.leaveFailed),
          { duration: 8000 },
        )
      else if (!isUnauthenticated(err))
        toast.warning(inPlace(t.editor.leaveDrafted, t.local.leaveDrafted), { duration: 8000 })
    } else if (c.state === 'conflict') toast.warning(t.editor.leftInConflict, { duration: 8000 })
  })
}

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

// One page being edited: its draft, its saves, and everything shown of it. It runs as the full page (`frame` of kind
// 'page') or in a side peek beside a listing ('peek'), where it is rich text only, leaves the window's title and the
// focus alone, and hands whatever would leave the page (a link, the history, a delete) to the panel.
export function EditorSession({
  space,
  userId,
  initial,
  frame,
  tap,
}: {
  space: string
  userId: string
  initial: Page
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
  const [drafts] = useState(() => draftStoreFor(ref))
  const [typingKept] = useState(
    () => erase && !canWrite && quota !== null && (initial.draft != null || loadDraft(ref) != null),
  )
  const [openedWritable] = useState(canWrite)
  const write = canWrite || (erase && quota !== null && (typingKept || openedWritable))
  // Saving a version is refused while the space is read only over a quota; drafts are not.
  const versions = canWrite
  const readOnly = !write
  const readOnlyRef = useRef(readOnly)
  const versionsRef = useRef(versions)
  useEffect(() => {
    readOnlyRef.current = readOnly
    versionsRef.current = versions
  })
  // What this browser kept is the text of someone who could write; it is not offered back.
  const [local] = useState(() => (write ? loadDraft(ref) : null))
  const [{ restore, unreadable }] = useState(() => {
    const plan = (draft: StoredDraft | null) =>
      planRestore(write ? initial : file, draft, docToMarkdown, (md) => docToMarkdown(markdownToDoc(md)))
    try {
      return { restore: plan(local), unreadable: null }
    } catch (e) {
      if (!local) throw e
      // A draft with a body this version cannot read: the page opens as if there were none.
      return { restore: plan(null), unreadable: local }
    }
  })
  const content: Content | null = restore.kind === 'file' ? null : restore.content
  const [fields, setFields] = useState<Fields>(() => (content ? content.fields : fieldsOf(initial.meta)))
  // What has been typed, readable when a request runs (see LiveDraft).
  const [live] = useState(() => new LiveDraft(fields, docToMarkdown))
  const [conflict, setConflict] = useState<ConflictInfo | null>(null)
  const [conflictOpen, setConflictOpen] = useState(false)
  const [moveOpen, setMoveOpen] = useState(false)
  // The Share dialog, and the space as it is shared: not in a peek, which has the bar of a side panel.
  const [shareOpen, setShareOpen] = useState(false)
  const shared = useActiveSpace().spaces.find((s) => s.id === space)
  const lost = useContext(LostAccess)
  const canShare = useCanShare() && !peek && !!shared && !lost
  // The reminder picker of the page: opened by the bell of the bar, the page's menu and the reminder line.
  const [remindOpen, setRemindOpen] = useState(false)
  const remindBell = useRef<HTMLButtonElement>(null)
  const remindAvailable = useTodosAvailable() && !peek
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
  const openHistory = () => (peek ? peek.onExpand({ openHistory: true }) : setHistoryOpen(true))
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
  // What the person's listings name the page by now: the draft's label while there is one, else the file's. A listing
  // is read again only when what is stored or dropped changes it.
  const listedAs = useRef<string | null>(null)
  const relabel = (meta: PageMeta, body: string, read: boolean) => {
    const key = draftLabelKey(meta, body)
    const opened = initial.draft ?? file
    listedAs.current ??= draftLabelKey(opened.meta, opened.body)
    if (key === listedAs.current) return
    listedAs.current = key
    if (read) void invalidateDraftLabels(qc, space)
  }
  const [controller] = useState(
    () =>
      new SaveController({
        scope: space,
        page: file,
        draft: initial.draft,
        seed: restore.seed,
        draftToken:
          restore.kind === 'local' || restore.kind === 'conflict' || restore.kind === 'server'
            ? restore.token
            : undefined,
        onExternalChange: reload.call,
        onMerge: mergeShown.call,
        onSavedOn: savedOnMerge.call,
        reachable: () => connection.state() !== 'away',
        read: live.read,
        api: {
          putDraft: (id, input, opts) => client.putDraft(id, input, opts),
          deleteDraft: (id, version, rev) => client.deleteDraft(id, version, rev),
          commit: (id, version) => client.commitPage(id, version),
          getPage: (id) => client.getPage(id),
        },
        // What the editor would write for the original text, so an edit that
        // is undone again is recognized as no change at all.
        normalizeBody: (md) => docToMarkdown(markdownToDoc(md)),
        drafts,
        readDraft: live.readStorable,
        // The lists show the file, but for the label of a page the person has a
        // draft of: a store or a drop that changes it reads the listings again.
        onStored: (id, stored) => {
          noteWrote(wroteKey(userId, space), id)
          relabel(stored.meta, stored.body, true)
        },
        onDropped: (page) => relabel(page.meta, page.body, true),
        // This also runs when the commit lands after the editor was left.
        onCommitted: (page) => {
          noteWrote(wroteKey(userId, space), page.id)
          relabel(page.meta, page.body, false)
          void invalidateListings(qc, space)
        },
        onConflict: (info) => {
          setConflict(info)
          setConflictOpen(true)
        },
      }),
  )
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot)
  // Said in full once: where the bar is narrow its status is an icon alone.
  const nowhere = snapshot.state === 'error' && !controller.keptHere && controller.hasUnsaved()
  const nowhereToast = `nowhere-${initial.id}`
  useEffect(() => {
    if (!nowhere) return
    toast.error(t.editor.save.notKept, { id: nowhereToast, description: t.editor.save.notKeptHint, duration: 12_000 })
    return () => void toast.dismiss(nowhereToast)
  }, [nowhere, nowhereToast])
  // A version that was asked for and is not made is said until it is, or until the person puts it away. (Not beside the
  // question of a conflict, which comes first.)
  const versionLost = snapshot.state === 'conflict' ? 0 : controller.versionLost
  useEffect(() => {
    if (!versionLost) return
    const id = `version-${initial.id}-${versionLost}`
    // (It is told of every end of the message, also of the one below.)
    let away = false
    toast.error(t.editor.save.versionLost, {
      id,
      duration: Infinity,
      closeButton: true,
      action: { label: t.editor.save.retry, onClick: () => void controller.retryVersion() },
      onDismiss: () => {
        if (!away) controller.dismissVersion(versionLost)
      },
    })
    return () => {
      away = true
      toast.dismiss(id)
    }
  }, [controller, versionLost, initial.id])
  // Reads the whole page as a save would write it (the header with the values as edited, then the body as Markdown),
  // while the editor is there; what it returns holds that in memory for the person to copy. Null: nothing to read, or
  // text of the source view that does not read, which that view holds whole.
  const rescueWhole = useRef<() => (() => void) | null>(() => null)

  // The person said yes to the app's own question: the browser does not ask it again.
  const agreed = useRef(false)

  // Declared before useEditor on purpose: React runs cleanups in declaration
  // order, so the unsaved content is captured while the editor still exists.
  useEffect(() => {
    controller.attach()
    if (document.visibilityState === 'hidden') controller.noticeHidden()
    const onHidden = () => {
      if (document.visibilityState === 'hidden') {
        controller.noticeHidden()
        controller.flushKeepalive()
      } else controller.noticeVisible() // back in view: retry a failed step, or see what changed elsewhere
    }
    const onPageHide = () => controller.flushKeepalive()
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      controller.persistNow()
      if (agreed.current) return
      // Text the server has not confirmed (typed, failed, in conflict) asks
      // first. The local draft keeps it either way; a draft the server holds is
      // committed by the server itself, so closing is fine.
      if (controller.hasUnsaved() || controller.state === 'error' || controller.state === 'conflict') {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    const onOnline = () => controller.noticeOnline()
    // Save a version, as the browser's own "save page" shortcut would suggest.
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault()
        if (!readOnlyRef.current && versionsRef.current) void controller.commit()
      }
    }
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('beforeunload', onBeforeUnload)
    window.addEventListener('online', onOnline)
    // PetalBook answers again: what is typed goes out, within 5 seconds when every window comes back at once.
    let late: ReturnType<typeof setTimeout> | undefined
    const offBack = connection.onBack((serverWasAway) => {
      clearTimeout(late)
      late = setTimeout(onOnline, serverWasAway ? Math.random() * 5_000 : 0)
    })
    const offAway = connection.subscribe(() => {
      if (connection.state() === 'away') controller.noticeAway()
    })
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('beforeunload', onBeforeUnload)
      window.removeEventListener('online', onOnline)
      clearTimeout(late)
      offBack()
      offAway()
      window.removeEventListener('keydown', onKeyDown)
      const done = controller.detach()
      watchLeave(done, controller, initial.id, controller.keptHere ? null : rescueWhole.current())
    }
  }, [controller, initial.id])

  // Before anything is stored: what this page cannot open stays, and its owner is shown the words of it.
  useEffect(() => {
    if (!unreadable) return
    drafts.hold(unreadable.token)
    offer(unreadable)
  }, [unreadable, drafts])

  // Once, on open: show the draft that was found, or raise the conflict it implies.
  useEffect(() => {
    switch (restore.kind) {
      case 'file':
        if (restore.dropLocal && local) drafts.clearIf(local.token)
        return
      case 'server':
        // Already on the server; the editor just shows it.
        if (restore.dropLocal && local) drafts.clearIf(local.token)
        live.bodyChanged()
        return
      case 'local':
        // Only in this browser: it goes to the server next. A body typed as
        // Markdown stays that text; one edited in the editor is its document.
        if (restore.content.typed) live.setBodyText(restore.content.markdown ?? '')
        else live.bodyChanged()
        controller.markDirty()
        return
      case 'conflict':
        if (restore.content.typed) live.setBodyText(restore.content.markdown ?? '')
        else live.bodyChanged()
        if (restore.dropLocal && local) drafts.clearIf(local.token)
        controller.enterConflict(restore.info, restore.unsaved)
    }
  }, [restore, local, drafts, live, controller])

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
    if (editor) tap?.open(editor)
  }, [editor, tap])
  // Where the tools are: at the top of the page, or above the keyboard in a window that is narrow or low (barPlace.ts),
  // and whether the page is laid out inside what the keyboard leaves. A narrow touch window has no format bar at the top
  // at all. (Not for a page that has just become read-only, before the editor is told so.)
  const touchPhone = useTouchPhone()
  const { place, shell: writing, stays: barStays } = useBarPlace(editor, !readOnly)
  // One pair of file inputs for both bars, kept while either comes and goes.
  const pickers = useFilePickers(editor)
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

  // Source text whose header does not read, if any (set once the source view exists).
  const brokenNow = useRef<() => RawSource | null>(() => null)
  // The last attempt to leave found such text and could not store it.
  const lostOnLeave = useRef(false)
  // Signing out asks before it ends the session, and the navigation after it is not asked about again.
  useEffect(
    () =>
      onMayLeave(
        () => {
          const text = brokenNow.current()
          const lost = text !== null && !setAsideSource(ref, text).stored
          if (!lost && !notSafe(controller.getSnapshot())) return true
          return (agreed.current = window.confirm(leaveMessage(controller, lost)))
        },
        () => (agreed.current = false),
      ),
    [ref, controller],
  )
  // (Source text that could not be set aside is known only by trying to: then the question comes all the same.)
  useAsksToLeave(snapshot.state === 'conflict' || (snapshot.state === 'error' && !isUnauthenticated(snapshot.error)))
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (!isAsking()) return false
    // Settings opens over this page and closes back to it: the page is not left.
    if (isSettingsHop(currentLocation, nextLocation)) return false
    // In a peek the listing around it changes its own address (sort, view, filters) and keeps the peek: that is not
    // leaving this page.
    if (
      peek &&
      nextLocation.pathname === currentLocation.pathname &&
      new URLSearchParams(nextLocation.search).get('peek') === initial.id
    )
      return false
    // Unfinished source text is set aside on the way out, and offered again
    // when the page is next opened. Only if the browser cannot keep it does
    // leaving ask first: it would be gone.
    const text = brokenNow.current()
    lostOnLeave.current = text !== null && !setAsideSource(ref, text).stored
    return lostOnLeave.current || notSafe(controller.getSnapshot())
  })
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (window.confirm(leaveMessage(controller, lostOnLeave.current))) blocker.proceed()
    else blocker.reset()
  }, [blocker, controller])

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
  // What floats at the bottom of the window (a message, the label of the connection) keeps above the bar there.
  useEffect(() => {
    if (!barSlot) return
    const root = document.documentElement
    const seen = new ResizeObserver(() => root.style.setProperty('--edit-bar', `${barSlot.offsetHeight}px`))
    seen.observe(barSlot)
    return () => {
      seen.disconnect()
      root.style.removeProperty('--edit-bar')
    }
  }, [barSlot])
  // In a peek the shell takes the panel's place, not the listing's.
  // Typing on a phone held sideways leaves the page two or three lines: the top bar goes away meanwhile.
  const low = useLowView() && shell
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
  const showContent = (f: Fields, markdown: string, chosen = false) => {
    if (!editor) return
    live.reset(f)
    setFields(f)
    if (chosen) editor.commands.setContent(markdownToDoc(markdown), { emitUpdate: false })
    else showInPlace(editor, markdownToDoc(markdown))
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
    reload.bind((fresh) => {
      // Source text that does not read was about the page as it was: it is set
      // aside, the page is shown as it is now, and the person is asked.
      // (When the browser cannot store it, the view keeps it and says so.)
      const had = sv.hasProblem()
      const parked = had && setAsideBroken()
      if (had && !parked) toast.warning(t.modes.changedUnderBroken, { duration: 12_000 })
      const plan = planRestore(fresh, null, docToMarkdown, (md) => docToMarkdown(markdownToDoc(md)))
      if (plan.kind === 'file') showContent(fieldsOf(fresh.meta), fresh.body)
      else {
        showContent(plan.content.fields, plan.content.markdown ?? fresh.body)
        live.bodyChanged()
        if (plan.kind === 'conflict') controller.enterConflict(plan.info, false)
      }
      // At once, not after a pause: a keystroke in between would be on the old text.
      if (parked) sv.noteRichChange({ fields: true, now: true })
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
    }
    // showContent closes over the editor, which exists once this runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controller, ref, reload, editor])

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

  // --- the cover ---
  // As the header being edited has it (the source view's header too), else as the file has it.
  const coverAddress = coverOf(fields.others ?? page.meta)
  const coverSrc = coverAddress ? addressToUrl(space, page.folder, coverAddress) : ''
  const ownIcon = typeof page.meta.icon === 'string' ? page.meta.icon : undefined
  const headIcon = usePageStyle(!!page.effectiveType && !ownIcon)({
    icon: ownIcon,
    effectiveType: page.effectiveType,
  }).icon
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
    historyOpen || (mode === 'source' ? sourceStrip : mode === 'split' || (formatBar && !keyboardBar))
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
      shown = historyOpen ? pageScroller.current?.firstElementChild : editorPane.current
    else if (was.mode !== mode)
      shown = was.mode === 'rich' ? sourcePane.current : was.mode === 'source' ? richScroller.current : null
    if (shown) arrive([shown])
  }, [mode, historyOpen, pageScroller, richScroller])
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
    headerBroken: sv.broken,
    retrying,
    trying,
    merge: merged.news,
  }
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
              'absolute right-[max(var(--bar-side),var(--safe-right),var(--corner))] z-30 flex items-center rounded-full bg-(--bar-ground) shadow-(--bar-shadow) motion-safe:animate-in motion-safe:fade-in',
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
              {/* A status, not a button: plain text on the same line, and only the icon where the bar is narrow. */}
              {readOnly && (
                <div
                  data-slot="bar-status"
                  onPointerEnter={(e) => (e.currentTarget.title = e.currentTarget.textContent ?? '')}
                  className={`${topBarStatus} min-w-0 fold-1:gap-0 fold-1:[&>*]:gap-0 fold-1:[&>*]:text-[0px]`}
                >
                  <span className="inline-flex items-center gap-1 text-xs" title={t.permissions.readOnlyNote}>
                    <Lock className="size-3.5" />
                    {t.permissions.readOnly}
                  </span>
                </div>
              )}
              <BarGroup>
                <StarButton
                  target={{ kind: 'page', target: page.id }}
                  labels={{ add: t.fav.addPage, remove: t.fav.removePage }}
                  className={topBarButton}
                />
                {remindAvailable && !historyOpen && (
                  <ReminderBell
                    ref={remindBell}
                    onOpen={() => setRemindOpen(true)}
                    className={`${topBarButton} max-md:hidden ${hideFrom[FOLD.extras]}`}
                  />
                )}
                {!historyOpen && !peek && <ModeSwitch mode={mode} wide={wide} onChange={changeMode} />}
                {!historyOpen && !peek && (
                  <Button
                    variant="ghost"
                    aria-pressed={backlinksOpen}
                    onClick={toggleBacklinks}
                    title={backlinksOpen ? t.pageLinks.backlinksClose : t.pageLinks.backlinksOpen}
                    aria-label={backlinksOpen ? t.pageLinks.backlinksClose : t.pageLinks.backlinksOpen}
                    className={`${topBarButton} ${hideFrom[FOLD.extras]}`}
                  >
                    <Link2 />
                  </Button>
                )}
                {!historyOpen && (
                  <Button
                    variant="ghost"
                    onClick={openHistory}
                    onPointerEnter={() => void readAhead(loadHistory)}
                    onFocus={() => void readAhead(loadHistory)}
                    title={t.history.openHint}
                    aria-label={t.history.open}
                    className={`${topBarTextButton} ${squareFrom[FOLD.words]} ${hideFrom[FOLD.extras]}`}
                  >
                    <History />
                    <span className={hideFrom[FOLD.words]}>{t.history.open}</span>
                  </Button>
                )}
                {!historyOpen && !readOnly && versions && (
                  <Button
                    variant="ghost"
                    disabled={!canSave}
                    onClick={() => void controller.commit()}
                    title={t.editor.saveVersionHint}
                    aria-label={t.editor.saveVersion}
                    className={`${topBarTextButton} ${squareFrom[FOLD.words]} ${hideFrom[FOLD.secondary]}`}
                  >
                    <Save />
                    <span className={hideFrom[FOLD.words]}>{t.editor.saveVersion}</span>
                  </Button>
                )}
                {canShare && !historyOpen && <ShareButton onClick={() => setShareOpen(true)} />}
                {!historyOpen && (
                  <PageMenu
                    page={page.id}
                    folder={page.folder}
                    title={fields.title.trim() || t.editor.titlePlaceholder}
                    updated={page.updated}
                    created={typeof page.meta.created === 'string' ? page.meta.created : undefined}
                    readOnly={readOnly || !versions}
                    canErase={erase}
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
                    onShare={canShare ? () => setShareOpen(true) : undefined}
                    onSave={() => void controller.commit()}
                    onMove={() => setMoveOpen(true)}
                    onDelete={() => setDeleteOpen(true)}
                  />
                )}
              </BarGroup>
            </>
          }
        >
          {peek ? (
            <PeekControls frame={peek} id={initial.id} />
          ) : phone ? (
            // A narrow window has no path (the menu goes to the folder), and the bar has the page's name once the big one is gone.
            <BarPageTitle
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
              readOnly={readOnly || !versions}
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
                    className={`${editorStrip} sticky z-20 bg-background/90 backdrop-blur ${mode === 'split' || inBox ? 'top-0' : 'top-(--topbar-h) group-data-[keyboard-shell]/shell:top-0'} ${keyboardBar ? 'invisible' : ''}`}
                  >
                    <div className={editorToolbarColumn(width)}>
                      <EditorToolbar editor={editor} pickers={pickers} held={writing} away={keyboardBar} />
                    </div>
                  </BarStrip>
                )}

                <Reveal edge open={!!coverSrc} className="shrink-0">
                  {coverSrc && (
                    <div data-stands="same" data-same={coverKey(coverSrc)}>
                      <CoverBanner
                        src={coverSrc}
                        peek={inPeek}
                        write={!readOnly}
                        onChange={openCover}
                        onRemove={removeCover}
                      />
                    </div>
                  )}
                </Reveal>
                <div className={`group/title ${editorColumn(width)}`}>
                  <div className="flex flex-wrap items-end gap-1">
                    <PageHeaderIcon
                      part="add"
                      id={initial.id}
                      folder={page.folder}
                      label={fields.title.trim() || t.editor.titlePlaceholder}
                      icon={typeof page.meta.icon === 'string' ? page.meta.icon : undefined}
                      color={typeof page.meta.color === 'string' ? page.meta.color : undefined}
                      effectiveType={page.effectiveType}
                    />
                    {!readOnly && !coverAddress && (
                      <button
                        type="button"
                        data-slot="add-cover"
                        onClick={openCover}
                        className="mb-1 inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground opacity-0 transition-opacity outline-none hover:bg-muted hover:text-foreground touch-hit focus-visible:opacity-100 pointer-coarse:opacity-70 [.group\/title:hover_&]:opacity-100"
                      >
                        <ImagePlus className="size-4" aria-hidden />
                        {t.cover.add}
                      </button>
                    )}
                  </div>
                  {/* The icon stands on the title's first line, before it. */}
                  <div
                    className="flex items-start gap-2"
                    data-stands="same"
                    data-same={headKey(fields.title, headIcon)}
                  >
                    <PageHeaderIcon
                      part="glyph"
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
                        readOnly={readOnly}
                        onChange={(v) => setField('title', v)}
                        onEnter={() => subtitleRef.current?.focus()}
                        placeholder={t.editor.titlePlaceholder}
                        label={t.editor.titlePlaceholder}
                        className="pb-title"
                      />
                    </div>
                  </div>
                  {(!readOnly || fields.subtitle !== '') && (
                    <div data-stands="same" data-same={subtitleKey(initial.id)} className="mt-1">
                      <AutoTextarea
                        ref={subtitleRef}
                        value={fields.subtitle}
                        readOnly={readOnly}
                        onChange={(v) => setField('subtitle', v)}
                        onEnter={() => editor?.commands.focus('start')}
                        placeholder={t.editor.subtitlePlaceholder}
                        label={t.editor.subtitlePlaceholder}
                        className="pb-subtitle"
                      />
                    </div>
                  )}
                  <div className="mt-4 mb-6 flex flex-col gap-2" data-stands="same" data-same={fieldsKey(initial.id)}>
                    <TagsEditor
                      tags={fields.tags}
                      onChange={setTags}
                      suggestions={tags.data?.tags ?? []}
                      readOnly={readOnly}
                    />
                    <SourcesEditor
                      sources={fields.source}
                      onChange={setSources}
                      used={sourceList.data?.sources ?? []}
                      presets={presets}
                      chosen={appearance.data?.sourcePresets != null}
                      readOnly={readOnly}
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
                          readOnly={readOnly}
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
                        anchor={() => {
                          // The bell when the bar shows it, else the page's menu button it was folded into.
                          const bell = remindBell.current
                          if (bell && bell.getClientRects().length > 0) return bell
                          return document.querySelector<HTMLElement>(`button[aria-label="${t.editor.more}"]`)
                        }}
                      />
                    )}
                  </div>
                  {editor && (
                    <>
                      {/* What Tiptap floats over the text (the bubble over a selection, a link's and an image's popover)
                          is a child of this box: placed in it, it scrolls with the text whatever it is that scrolls. */}
                      <div data-stands="same" data-same={textKey(initial.id)}>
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
                            bar={keyboardBar ? barSlot : null}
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
        {/* The bar above the keyboard, and what opens over it, in the flow at the end of the shell. */}
        <div
          ref={setBarSlot}
          data-bar-slot
          className="shrink-0 empty:hidden group-data-[moving]/shell:relative group-data-[moving]/shell:z-40"
        />
      </div>

      {backlinksPresence.mounted && (
        <BacklinksPanel
          pageId={initial.id}
          onClose={toggleBacklinks}
          overlay={!beside}
          leaving={backlinksPresence.leaving}
        />
      )}

      {conflict && (
        <ConflictDialog
          open={conflictOpen}
          onOpenChange={setConflictOpen}
          info={conflict}
          onKeepMine={keepMine}
          onUseTheirs={useTheirs}
        />
      )}
      {canShare && shared && (
        <PageShareDialog
          open={shareOpen}
          onOpenChange={setShareOpen}
          space={shared}
          page={initial.id}
          title={fields.title.trim() || t.editor.untitled}
        />
      )}
      {!readOnly && (
        <CoverDialog
          open={coverOpen}
          onOpenChange={setCoverOpen}
          space={space}
          current={coverFile?.kind === 'file' ? coverFile.path : ''}
          hasCover={coverAddress !== ''}
          images={coverImages}
          upload={(blob, name) => client.uploadAsset(initial.id, blob, name)}
          getMaxUpload={getMaxUpload}
          choose={chooseCover}
        />
      )}
      {!readOnly && (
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
