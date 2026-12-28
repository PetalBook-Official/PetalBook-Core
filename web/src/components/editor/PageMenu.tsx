import { useState } from 'react'
import {
  Download,
  Flag,
  ExternalLink,
  Folder,
  FolderInput,
  Globe,
  GlobeLock,
  History,
  ImageMinus,
  ImagePlus,
  Link2,
  MoreHorizontal,
  Palette,
  MoveHorizontal,
  Bell,
  Pin,
  PinOff,
  FilePlus2,
  PenLine,
  Maximize2,
  Save,
  Search,
  Send,
  Trash2,
  UserPlus,
} from 'lucide-react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import {
  useCanExport,
  useCan,
  useSession,
  usePage,
  usePinPage,
  usePublishPage,
  useSpaceId,
  useUnpinPage,
  useUrls,
} from '@/api/hooks'
import { ActionMenu, type ActionGroup, type ActionItem } from '@/components/ui/action-menu'
import { useFileOps } from '@/components/files/FileOps'
import { useBarFold } from '@/components/layout/TopBar'
import { FOLD } from '@/components/layout/topBarFold'
import { topBarButton } from '@/components/layout/topBarStyles'
import { failureText } from '@/lib/failure'
import { inDevicePlace, inLocalPlace, inShell, opensWindows, printsHere, sharesPdf } from '@/lib/shell'
import { linkToSend } from '@/lib/pageAddress'
import { usePublicOrigin } from '@/lib/publicAddress'
import { canSendOut, pageAttachments, sendOut, sendsFiles, type Attachment } from '@/lib/sendOut'
import { viewAsId } from '@/lib/viewAs'
import { tso } from '@/i18n/sendOut'
import { sendOutEn } from '@/i18n/sendOut/en-US'
import { sendOutZhCN } from '@/i18n/sendOut/zh-CN'
import { absoluteTime, relativeTime } from '@/lib/time'
import { countCharacters, countWords } from '@/lib/wordCount'
import { t, type Messages } from '@/i18n'
import { tp } from '@/i18n/publish'
import { ttd } from '@/i18n/todos'
import { todosEn } from '@/i18n/todos/en-US'
import { todosZhCN } from '@/i18n/todos/zh-CN'
import { useIsMobile } from '@/hooks/use-mobile'
import { useQuickCapture } from '@/components/layout/QuickCapture'
import { useSearchDialog } from '@/components/search/SearchDialog'
import { tnav } from '@/i18n/nav'
import { useShellBarPlace } from '@/lib/windowEdges'
import { enPublish, zhPublish } from '@/i18n/publishBoth'
import { en } from '@/i18n/en-US'
import { zhCN } from '@/i18n/zh-CN'
import { tsh } from '@/i18n/sharing'
import { sharingEn } from '@/i18n/sharing/en-US'
import { sharingZhCN } from '@/i18n/sharing/zh-CN'
import { useDefaultWidth, widthName, type PageWidth } from '@/lib/pageWidth'
import type { PeekFrame } from './editorFrame'
import { ReportDialog } from '@/components/moderation/ReportDialog'
import { useReportableSpace } from '@/components/moderation/useReportAvailable'
import { tmo } from '@/i18n/moderation'
import { ExportDialog } from './ExportDialog'
import { PageWidthDialog } from './PageWidthDialog'
import { failureWords, SendDialog, textToSend, type Sending } from './SendDialog'

// What the menu tells of the page, read when the menu opens (and not again while it is open): the size of the text,
// and how long ago the file was written.
interface Facts {
  words: number
  characters: number
  now: number
  // The files the page's text shows or links to, where they can be sent.
  files: Attachment[]
}

// The label of an action in both languages, so that either is found whichever one the interface is in.
// The words the search finds an action by besides its label, from both dictionaries.
const bothWords = (key: keyof typeof en.pageMenu.keywords) =>
  `${en.pageMenu.keywords[key]} ${zhCN.pageMenu.keywords[key]}`
const bothLabels = (pick: (m: Messages) => string) => `${pick(en)} ${pick(zhCN)}`

// The "…" menu of the top bar: what the bar has folded away (see topBarFold) is in it, besides what is always there,
// and it can be searched. In a peek it also opens the page in full.
export function PageMenu({
  page,
  folder,
  title,
  pageTitle,
  updated,
  created,
  readOnly,
  canErase,
  canSave,
  backlinksOpen,
  peek,
  readText,
  readMarkdown,
  cover,
  onCover,
  onRemoveCover,
  width,
  onWidth,
  onHistory,
  onBacklinks,
  onRemind,
  onShare,
  onSave,
  onMove,
  onDelete,
}: {
  page: string
  folder: string
  // What the page is called, for the picker of its icon.
  title: string
  // The page's own title, '' for none: what goes with it to another app.
  pageTitle: string
  // When the file was last written, as the server says it.
  updated: string
  // The date the page's header gives, as it is written there.
  created?: string
  readOnly: boolean
  // Whether the page may be deleted: given where it differs from the page being editable (a space read only over a quota
  // still deletes). Without it, as editable.
  canErase?: boolean
  canSave: boolean
  backlinksOpen: boolean
  peek: PeekFrame | null
  // The text of the page body as it is now, typed and not yet saved too.
  readText: () => string
  // The same as Markdown, for what is sent to another app.
  readMarkdown: () => string
  // Whether the page has a cover; choosing one opens its dialog, removing it saves at once.
  cover: boolean
  onCover: () => void
  onRemoveCover: () => void
  // The width the page names in its header, null for none (the person's default then); choosing saves the header.
  width: PageWidth | null
  onWidth: (width: PageWidth | null) => void
  onHistory: () => void
  // Absent in a peek, which has no backlinks panel.
  onBacklinks?: () => void
  // Opens the reminder picker; absent where a page has no to-dos (a peek, a server with no accounts, a view as a person).
  onRemind?: () => void
  // Opens the Share dialog; absent where there is nothing to share with (a server without accounts, a view).
  onShare?: () => void
  onSave: () => void
  onMove: () => void
  onDelete: () => void
}) {
  const fold = useBarFold()
  const search = useSearchDialog()
  const capture = useQuickCapture()
  const mayCreate = useCan('write')
  // A phone has no bar at the bottom of a document (BottomBar): Search and New are here. A shell's bar at the side stays.
  const phone = useIsMobile()
  const barPlace = useShellBarPlace()
  const barAway = phone && barPlace !== 'side'
  const space = useSpaceId()
  const urls = useUrls()
  const ops = useFileOps()
  const data = usePage(space, page).data
  const pin = usePinPage()
  const unpin = useUnpinPage()
  const publish = usePublishPage()
  // Making a page public is a commit of its header, and the manage role's alone (publish.page).
  // Where there are accounts the switch is in the Share dialog of the page.
  const single = useSession().data?.mode !== 'accounts'
  // (The engine of a phone serves nobody else: it has no public pages.)
  const canPublish = useCan('manage') && !readOnly && !!data && single && !inDevicePlace()
  const publicUrl = data?.public?.url
  const [facts, setFacts] = useState<Facts | null>(null)
  const pinned = !!data?.pinned
  const fallback = useDefaultWidth()
  const [widthOpen, setWidthOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const canExport = useCanExport()
  const navigate = useNavigate()
  const reportable = !!useReportableSpace(space)
  const [reporting, setReporting] = useState(false)
  const origin = usePublicOrigin()
  const own = origin === null || inLocalPlace() ? null : origin + urls.page(page)
  const published = single ? publicUrl : undefined
  const [sending, setSending] = useState<Sending | null>(null)
  // The icon of the menu's button, to say where a sheet points.
  const [more, setMore] = useState<SVGSVGElement | null>(null)
  // What "Send to another app" has to choose from; with the text alone, the system's sheet opens at once.
  const sendable: Sending | null = canSendOut()
    ? {
        space,
        page,
        title: pageTitle,
        own,
        published,
        shared: !single && viewAsId() === null,
        readMarkdown,
        text: canExport,
        asFile: sendsFiles(),
        pdf: sharesPdf() && !peek,
        unsaved: canSave,
        files: facts?.files ?? [],
      }
    : null
  const asks =
    !!sendable &&
    (linkToSend(undefined, own, published) !== null || (sendable.asFile && canExport) || sendable.files.length > 0)
  const sendText = () => {
    const made = textToSend({ title: pageTitle, readMarkdown })
    if ('problem' in made) return void toast.error(made.problem)
    const { x, y, width, height } = (more?.closest('button') ?? document.body).getBoundingClientRect()
    void sendOut({ title: pageTitle, text: made.text, at: { x, y, width, height } }).then(
      (failure) => failure && toast.error(failureWords(tso.failed, failure)),
    )
  }

  const actions: Record<string, ActionItem | false> = {
    openFull: !!peek && {
      id: 'openFull',
      label: t.peek.expand,
      keywords: `${bothLabels((m) => m.peek.expand)} ${bothWords('openFull')}`,
      icon: <Maximize2 />,
      onSelect: () => peek.onExpand(),
    },
    newTab: !!peek &&
      opensWindows() && {
        id: 'newTab',
        label: inShell() ? t.manage.openNewTabInApp : t.manage.openNewTab,
        keywords: `${bothLabels((m) => (inShell() ? m.manage.openNewTabInApp : m.manage.openNewTab))} ${bothWords('newTab')}`,
        icon: <ExternalLink />,
        onSelect: () => void window.open(urls.page(page), '_blank', 'noopener'),
      },
    // A narrow window has no path in its bar: the one step up from it that Back does not promise.
    folder: phone && {
      id: 'folder',
      label: t.pageMenu.goToFolder,
      keywords: `${bothLabels((m) => m.pageMenu.goToFolder)} ${bothWords('goToFolder')}`,
      icon: <Folder />,
      onSelect: () => void navigate(urls.folder(folder)),
    },
    search: barAway && {
      id: 'search',
      label: t.pageMenu.openSearch,
      keywords: `${bothLabels((m) => m.nav.search)} search find`,
      icon: <Search />,
      onSelect: search.open,
    },
    newPage: barAway &&
      !!ops && {
        id: 'newPage',
        label: t.manage.newPage,
        keywords: `${bothLabels((m) => m.manage.newPage)} new page 新建`,
        icon: <FilePlus2 />,
        disabled: !mayCreate,
        reason: mayCreate ? undefined : tnav.readOnly,
        onSelect: () => void ops.newPage(folder),
      },
    quickNote: barAway && {
      id: 'quickNote',
      label: t.nav.quickNote,
      keywords: `${bothLabels((m) => m.nav.quickNote)} new note 新建`,
      icon: <PenLine />,
      disabled: !capture.available,
      reason: capture.available ? undefined : tnav.readOnly,
      onSelect: capture.open,
    },
    history: {
      id: 'history',
      label: t.history.open,
      keywords: `${bothLabels((m) => m.history.open)} ${bothWords('history')}`,
      icon: <History />,
      onSelect: onHistory,
    },
    backlinks: fold >= FOLD.extras &&
      !!onBacklinks && {
        id: 'backlinks',
        label: backlinksOpen ? t.pageLinks.backlinksClose : t.pageLinks.backlinksOpen,
        keywords: `${bothLabels((m) => m.pageLinks.backlinksOpen)} ${bothLabels((m) => m.pageLinks.backlinksClose)} ${bothWords('backlinks')}`,
        icon: <Link2 />,
        onSelect: onBacklinks,
      },
    // The bell of the bar does it on a wide screen; a phone's bar has none, and a bar that folded it away has it here.
    remind: !!onRemind &&
      (phone || fold >= FOLD.extras) && {
        id: 'remind',
        label: ttd.page.action,
        keywords: `${todosEn.page.action} ${todosZhCN.page.action} reminder to-do todo 提醒 待办`,
        icon: <Bell />,
        onSelect: onRemind,
      },
    save: fold >= FOLD.secondary &&
      !readOnly && {
        id: 'save',
        label: t.editor.saveVersion,
        keywords: `${bothLabels((m) => m.editor.saveVersion)} ${bothWords('saveVersion')}`,
        icon: <Save />,
        disabled: !canSave,
        onSelect: onSave,
      },
    share: !!onShare && {
      id: 'share',
      label: tsh.share,
      keywords: `${sharingEn.share} ${sharingZhCN.share} share 分享`,
      icon: <UserPlus />,
      onSelect: onShare,
    },
    send: !!sendable &&
      (asks || canExport) && {
        id: 'send',
        label: asks ? tso.menu : tso.menuNow,
        keywords: `${sendOutEn.menuNow} ${sendOutZhCN.menuNow} send 发送`,
        icon: <Send />,
        onSelect: asks ? () => setSending(sendable) : sendText,
      },
    pin: !readOnly &&
      !!data && {
        id: 'pin',
        label: pinned ? t.pins.unpin : t.pins.pin,
        keywords: `${bothLabels((m) => m.pins.pin)} ${bothLabels((m) => m.pins.unpin)} ${bothWords('pin')}`,
        icon: pinned ? <PinOff /> : <Pin />,
        disabled: pin.isPending || unpin.isPending,
        // The menu closes, and this action with it, before the answer: the promise still settles, where a callback
        // of mutate would be dropped.
        onSelect: () =>
          void (pinned ? unpin : pin)
            .mutateAsync({ folder: data.folder, id: page })
            .catch((e: unknown) =>
              toast.error(t.fmt.labeled(pinned ? t.pins.unpinFailed : t.pins.pinFailed, failureText(e))),
            ),
      },
    publish: canPublish && {
      id: 'publish',
      label: publicUrl ? tp.menu.unpublish : tp.menu.publish,
      keywords: `${enPublish.menu.publish} ${zhPublish.menu.publish} ${enPublish.menu.keywords.publish} ${zhPublish.menu.keywords.publish}`,
      icon: publicUrl ? <GlobeLock /> : <Globe />,
      disabled: publish.isPending,
      onSelect: () =>
        void publish
          .mutateAsync({ id: page, publish: !publicUrl })
          .catch((e: unknown) =>
            toast.error(t.fmt.labeled(publicUrl ? tp.menu.unpublishFailed : tp.menu.publishFailed, failureText(e))),
          ),
    },
    copyPublic: canPublish &&
      !!publicUrl && {
        id: 'copyPublic',
        label: tp.menu.copy,
        keywords: `${enPublish.menu.copy} ${zhPublish.menu.copy} ${enPublish.menu.keywords.copy} ${zhPublish.menu.keywords.copy}`,
        icon: <Link2 />,
        onSelect: () =>
          void navigator.clipboard.writeText(publicUrl).then(
            () => toast.success(tp.menu.copied),
            () => toast.error(tp.menu.copyFailed),
          ),
      },
    icon: !readOnly &&
      !!ops && {
        id: 'icon',
        label: t.icons.menu,
        keywords: `${bothLabels((m) => m.icons.menu)} ${bothWords('icon')}`,
        icon: <Palette />,
        onSelect: () => ops.setStyle({ kind: 'page', id: page, folder, label: title }),
      },
    cover: !readOnly && {
      id: 'cover',
      label: cover ? t.cover.change : t.cover.add,
      keywords: `${bothLabels((m) => m.cover.add)} ${bothLabels((m) => m.cover.change)} ${bothWords('cover')}`,
      icon: <ImagePlus />,
      onSelect: onCover,
    },
    removeCover: !readOnly &&
      cover && {
        id: 'removeCover',
        label: t.cover.removeCover,
        keywords: `${bothLabels((m) => m.cover.removeCover)} ${bothWords('cover')}`,
        icon: <ImageMinus />,
        onSelect: onRemoveCover,
      },
    width: !readOnly && {
      id: 'width',
      label: t.pageWidth.menu,
      keywords: `${bothLabels((m) => m.pageWidth.menu)} ${bothWords('width')}`,
      icon: <MoveHorizontal />,
      hint: widthName(width ?? fallback),
      onSelect: () => setWidthOpen(true),
    },
    // (Nothing to choose from: no files, and a phone's app that does not print.)
    export: !!data &&
      (canExport || printsHere()) && {
        id: 'export',
        label: t.exporting.menu,
        keywords: `${bothLabels((m) => m.exporting.menu)} ${bothWords('export')} ${printsHere() ? bothWords('print') : ''}`,
        icon: <Download />,
        onSelect: () => setExportOpen(true),
      },
    move: !readOnly && {
      id: 'move',
      label: t.editor.move,
      keywords: `${bothLabels((m) => m.editor.move)} ${bothWords('move')}`,
      icon: <FolderInput />,
      onSelect: onMove,
    },
    report: reportable &&
      !!data && {
        id: 'report',
        label: tmo.report.page,
        keywords: `${tmo.report.page} report 举报`,
        icon: <Flag />,
        onSelect: () => setReporting(true),
      },
    delete: (canErase ?? !readOnly) && {
      id: 'delete',
      label: t.editor.delete,
      keywords: `${bothLabels((m) => m.editor.delete)} ${bothWords('delete')}`,
      icon: <Trash2 />,
      destructive: true,
      onSelect: onDelete,
    },
  }
  const only = (...ids: string[]) => ids.map((id) => actions[id]).filter((a): a is ActionItem => !!a)
  const groups: ActionGroup[] = [
    { id: 'go', actions: only('folder', 'search', 'newPage', 'quickNote') },
    { id: 'open', actions: only('openFull', 'newTab') },
    {
      id: 'page',
      actions: only(
        'share',
        'send',
        'history',
        'backlinks',
        'remind',
        'save',
        'pin',
        'publish',
        'copyPublic',
        'icon',
        'cover',
        'removeCover',
        'width',
        'export',
        'move',
        'report',
      ),
    },
    { id: 'delete', actions: only('delete') },
  ].filter((g) => g.actions.length > 0)

  const read = () => {
    const text = readText()
    const files = sendsFiles() ? pageAttachments(readMarkdown(), space, folder) : []
    setFacts({ words: countWords(text), characters: countCharacters(text), now: Date.now(), files })
  }
  // Who last committed the page, when the server knows; the time then is the commit's. Otherwise only the time the
  // file was written.
  const editor = data?.lastEditor
  const editedAt = editor?.at ?? updated
  const edited = facts ? relativeTime(editedAt, facts.now) : ''

  return (
    <>
      <ActionMenu
        label={t.pageMenu.label}
        searchLabel={t.pageMenu.search}
        placeholder={t.pageMenu.placeholder}
        emptyLabel={t.pageMenu.empty}
        resultsLabel={t.pageMenu.results}
        groups={groups}
        onOpen={read}
        trigger={{ label: t.editor.more, className: topBarButton, children: <MoreHorizontal ref={setMore} /> }}
        footer={(close) =>
          facts && (
            <dl className="flex flex-col">
              <div className="flex min-h-6 items-center">
                <dt className="sr-only">{t.pageMenu.size}</dt>
                <dd>
                  {t.pageMenu.words(facts.words)} · {t.pageMenu.characters(facts.characters)}
                </dd>
              </div>
              {edited && (
                <div className="flex min-h-6 items-center">
                  <dt className="sr-only">{t.pageMenu.lastEdit}</dt>
                  {/* flex-1: the line takes the menu's width. Sized to its content instead, the button's negative margin
                    left it a few pixels short and even a short name was cut. */}
                  <dd className="min-w-0 flex-1">
                    {/* The name is the index's, read with the page: the menu asks for nothing. The history says what changed. */}
                    <button
                      type="button"
                      title={absoluteTime(editedAt)}
                      onClick={() => {
                        close()
                        onHistory()
                      }}
                      className="-mx-1 inline-flex min-h-6 max-w-full items-center rounded px-1 underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 touch-hit-y"
                    >
                      {editor ? (
                        <>
                          {/* A long name is cut with an ellipsis; the time after it stays. */}
                          <span className="min-w-0 truncate">{t.pageMenu.editedBy(editor.name)}</span>
                          <span className="shrink-0 whitespace-pre"> · {edited}</span>
                        </>
                      ) : (
                        t.pageMenu.edited(edited)
                      )}
                    </button>
                  </dd>
                </div>
              )}
              {canPublish && publicUrl && (
                <div className="flex min-h-6 items-center">
                  <dt className="sr-only">{tp.menu.address}</dt>
                  <dd className="min-w-0 flex-1">
                    {/* The address is shown, and opens in its own tab: the menu's own action copies it. */}
                    <a
                      href={publicUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="-mx-1 inline-flex min-h-6 max-w-full items-center gap-1 rounded px-1 underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 touch-hit-y"
                    >
                      <Globe aria-hidden="true" className="size-3 shrink-0" />
                      <span className="min-w-0 truncate">{publicUrl}</span>
                    </a>
                  </dd>
                </div>
              )}
              {created && (
                <div className="flex min-h-6 items-center">
                  <dt className="sr-only">{t.pageMenu.createdLabel}</dt>
                  <dd>{t.pageMenu.created(created)}</dd>
                </div>
              )}
            </dl>
          )
        }
      />
      {exportOpen && (
        <ExportDialog
          page={page}
          onPrint={() => void navigate(urls.print(page))}
          onClose={() => setExportOpen(false)}
        />
      )}
      {sending && (
        <SendDialog
          what={sending}
          onManage={
            onShare &&
            (() => {
              setSending(null)
              onShare()
            })
          }
          onClose={() => setSending(null)}
        />
      )}
      {reporting && (
        <ReportDialog target={{ kind: 'page', space, page }} subject={title} onClose={() => setReporting(false)} />
      )}
      {widthOpen && (
        <PageWidthDialog
          own={width}
          fallback={fallback}
          onChoose={(w) => {
            setWidthOpen(false)
            onWidth(w)
          }}
          onClose={() => setWidthOpen(false)}
        />
      )}
    </>
  )
}
