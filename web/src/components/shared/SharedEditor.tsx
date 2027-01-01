// A page that is edited by somebody who has only that page (docs/api.md, "Editing a page that is shared"): its text,
// and its title where that is given, saved as every page is. No folder, no properties and no links to other pages: the
// person knows of none. Somebody without an account (`guest`) changes the text and nothing else: no files, and the
// server alone writes the page from what they typed.

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router'
import { EditorContent, useEditor } from '@tiptap/react'
import { toast } from 'sonner'
import { api, ApiError, onSignedOut } from '@/api/client'
import { connection } from '@/api/exchange'
import type { MergeAttribution, SharedPage } from '@/api/types'
import { AutoTextarea } from '@/components/editor/AutoTextarea'
import { useBarPlace } from '@/components/editor/barPlace'
import { ImagePopover, LinkPopover, SelectionBubble } from '@/components/editor/BubbleToolbar'
import { ConflictDialog } from '@/components/editor/ConflictDialog'
import { EditorTools } from '@/components/editor/EditorTools'
import { EditorToolbar } from '@/components/editor/EditorToolbar'
import { setEditableQuietly } from '@/components/editor/editable'
import { useEditBarHeight, useKeyboardShell } from '@/components/editor/keyboardShell'
import { useMergeNews } from '@/components/editor/mergeNews'
import { createPageExtensions } from '@/components/editor/pageExtensions'
import { useRestored, useSaveEvents, useSaveNotices } from '@/components/editor/pageSaving'
import { SaveIndicator, SaveNews, useSaidAway } from '@/components/editor/SaveIndicator'
import { TableControls } from '@/components/editor/table/TableControls'
import { useAskedRetry } from '@/components/editor/useCalmSave'
import { useFilePickers, type Pickers } from '@/components/editor/useFilePickers'
import { BarStrip } from '@/components/layout/BarStrip'
import { editorStrip, editorToolbarColumn } from '@/components/layout/frames'
import { LeaveQuestion } from '@/components/layout/LeaveQuestion'
import { isSettingsHop } from '@/components/settings/useSettings'
import { LostBar } from '@/components/sharing/LostBar'
import { planRestore, type Content } from '@/editor/draftRestore'
import {
  draftRefFor,
  draftStoreFor,
  draftsToOpen,
  parseSavedMarker,
  savedMarkerKey,
  sharedDraftId,
} from '@/editor/draftStore'
import { offer, offerOthers } from '@/editor/keptDrafts'
import { LateBound } from '@/editor/lateBound'
import { keepHere, losesText } from '@/editor/leaveRule'
import { LiveDraft } from '@/editor/liveDraft'
import { fieldsOf, SaveController, storePace, type ConflictInfo, type Fields } from '@/editor/saveController'
import { showInPlace } from '@/editor/showInPlace'
import { useTouchPhone } from '@/hooks/use-mobile'
import { useLowView } from '@/hooks/use-visual-viewport'
import { rescueText } from '@/lib/rescuedText'
import { openAddress } from '@/lib/openFile'
import type { Under } from '@/lib/scrolledUnder'
import { getUploadOriginal } from '@/lib/uploadPrefs'
import { docToMarkdown, markdownToDoc } from '@/markdown'
import { t } from '@/i18n'
import { tgu } from '@/i18n/guests'
import { tps } from '@/i18n/pageSharing'
import { useGuestPlace } from './guestPlace'
import { SharedCover } from './SharedCover'
import { Updated } from './Updated'
import { sharedHref, type SharedAt } from './sharedDoc'
import { asPage, sharedDrafts } from './sharedSaves'
import { StatusSlot } from './statusSlot'

// What the page gives the person as it was last read, for the editor and its saves, which are made once.
class Now {
  private at: SharedAt
  private page: SharedPage
  constructor(at: SharedAt, page: SharedPage) {
    this.at = at
    this.page = page
  }
  set(at: SharedAt, page: SharedPage) {
    this.at = at
    this.page = page
    this.refused = undefined
  }
  // What the server said it takes, when it refused a type: until the page is read again.
  private refused?: string[]
  readonly types = () => this.refused ?? this.page.attachmentTypes
  readonly refuse = (allowed: string[]) => {
    this.refused = allowed
  }
  readonly mayTitle = () => this.page.editTitle === true
  // Of the organization the page is in, not of the person's own.
  readonly maxUpload = () => this.page.maxUpload
  readonly href = (address: string, title?: string | null) => sharedHref(this.at, address, title) ?? ''
}

const NO_FILES: Pickers = {}

const underPage: Under = (bar) => ({ box: bar.closest('[data-keyboard-scroller]'), window: true })

export default function SharedEditor({
  space,
  userId,
  guest = false,
  takesFocus = false,
  initial,
  data,
  rev,
  pageHref,
  titleRef,
  frame,
  after,
  onRefused,
  unsavedRef,
}: {
  space: string
  userId: string
  guest?: boolean
  // They pressed a button to edit it: the keyboard goes into the text.
  takesFocus?: boolean
  // The page as it was when the editing began, and as it was last read.
  initial: SharedPage
  data: SharedPage
  // The rev the server says the page has.
  rev: string | undefined
  pageHref: SharedAt['pageHref']
  titleRef?: Ref<HTMLHeadingElement>
  frame: (title: string | null, body: ReactNode) => ReactNode
  after?: ReactNode
  // A save was refused: what the person may do is asked again.
  onRefused: () => void
  // Reads what was typed and not saved, null when there is no such thing.
  unsavedRef: { current: (() => string | null) | null }
}) {
  const navigate = useNavigate()
  const id = initial.id
  // What the text leads to, with the links that are open to the person by now.
  const at = useMemo<SharedAt>(
    () => ({ space, page: id, openLinks: data.openLinks, pageHref }),
    [space, id, data.openLinks, pageHref],
  )
  const [now] = useState(() => new Now(at, initial))
  useEffect(() => now.set(at, data))
  const [opened] = useState(() => asPage(initial))
  const [file] = useState(() => ({ ...opened, draft: undefined }))
  const [ref] = useState(() => draftRefFor(userId, space, sharedDraftId(id)))
  const [drafts] = useState(() => draftStoreFor(ref))
  const [{ local, others }] = useState(() => draftsToOpen(ref))
  const [{ restore, unreadable }] = useState(() => {
    const plan = (draft: typeof local) =>
      planRestore(opened, draft, docToMarkdown, (md) => docToMarkdown(markdownToDoc(md)))
    try {
      return { restore: plan(local), unreadable: null }
    } catch (e) {
      // This version cannot read what is kept: the page opens as it is, and the words of it are shown.
      if (!local) throw e
      return { restore: plan(null), unreadable: local }
    }
  })
  const content: Content | null = restore.kind === 'file' ? null : restore.content
  const [fields, setFields] = useState<Fields>(() => (content ? content.fields : fieldsOf(opened.meta)))
  const [live] = useState(() => new LiveDraft(fields, docToMarkdown))
  const [initialDoc] = useState(() => content?.doc ?? markdownToDoc(content?.markdown ?? opened.body))
  const [conflict, setConflict] = useState<ConflictInfo | null>(null)
  const [conflictOpen, setConflictOpen] = useState(false)
  const [reload] = useState(() => new LateBound<[ReturnType<typeof asPage>]>())
  const [mergeShown] = useState(() => new LateBound<[MergeAttribution | undefined]>())
  const [controller] = useState(
    () =>
      new SaveController({
        scope: `shared ${space}`,
        page: file,
        draft: opened.draft,
        seed: restore.seed,
        draftToken:
          restore.kind === 'local' || restore.kind === 'conflict' || restore.kind === 'server'
            ? restore.token
            : undefined,
        onExternalChange: reload.call,
        onMerge: mergeShown.call,
        reachable: () => connection.state() !== 'away',
        read: live.read,
        api: sharedDrafts(space, now.mayTitle),
        normalizeBody: (md) => docToMarkdown(markdownToDoc(md)),
        // The server says how long to wait between two stores.
        ...storePace(initial.storeAfter ?? 2),
        commits: !guest,
        drafts,
        readDraft: live.readStorable,
        onConflict: (info) => {
          setConflict(info)
          setConflictOpen(true)
        },
      }),
  )
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot)
  useSaveNotices(controller, snapshot, id)
  const refused = snapshot.state === 'error' && snapshot.error instanceof ApiError ? snapshot.error : null
  const place = useGuestPlace(space, id, () => controller.retry())
  const unanswered = refused?.code === 'captcha_required' ? refused : null
  const { askAgain } = place
  useEffect(() => {
    if (unanswered) askAgain(unanswered)
    // Once for each refusal.
  }, [unanswered]) // eslint-disable-line react-hooks/exhaustive-deps
  // Reading is left, or nothing.
  const stopped =
    refused !== null &&
    !unanswered &&
    (refused.status === 403 || refused.status === 404 || refused.code === 'page_format_newer')
  const readOnly = data.access !== 'edit' || stopped
  const readOnlyRef = useRef(readOnly)
  useEffect(() => {
    readOnlyRef.current = readOnly
  })
  const onRefusedRef = useRef(onRefused)
  useEffect(() => {
    onRefusedRef.current = onRefused
  })
  useEffect(() => {
    if (stopped) onRefusedRef.current()
  }, [stopped])
  // The right is back: what was kept goes out.
  const may = data.access === 'edit'
  const could = useRef(may)
  useEffect(() => {
    if (may && !could.current) void controller.retry()
    could.current = may
  }, [may, controller])
  const words = useRef<() => string>(() => '')
  const agreed = useRef(false)
  const title = useRef(fields.title)
  useEffect(() => {
    title.current = fields.title
  })
  const rescue = useRef(() => {
    const text = words.current()
    return () => rescueText({ ref, title: title.current, text })
  })
  useSaveEvents(controller, {
    id,
    text: ref,
    agreed,
    maySave: () => !readOnlyRef.current,
    rescue: () => rescue.current(),
  })
  useEffect(
    () =>
      onSignedOut(() => {
        if (controller.persistNow() === false) rescue.current()()
      }),
    [controller],
  )
  useEffect(() => {
    if (!unreadable) return
    drafts.hold(unreadable.token)
    offer(unreadable)
  }, [unreadable, drafts])
  useEffect(() => offerOthers(opened, others), [opened, others])
  useRestored(restore, local, drafts, live, controller)

  const [extensions] = useState(() =>
    createPageExtensions({
      space,
      pageId: id,
      getFolder: () => '',
      resolve: (address, linkTitle) => (/^(data:|blob:)/i.test(address) ? address : now.href(address, linkTitle)),
      getMaxUpload: now.maxUpload,
      getTypes: now.types,
      onTypesRefused: now.refuse,
      upload: (blob, name) => api.uploadSharedAsset(space, id, blob, name),
      ...(guest ? { noFiles: tgu.page.noFiles } : {}),
      getOriginal: getUploadOriginal,
      notify: (message) => void toast.error(message),
    }),
  )
  const editor = useEditor({
    extensions,
    content: initialDoc,
    editable: !readOnly,
    editorProps: { attributes: { class: 'pb-prose', 'aria-label': tps.reader.content } },
    onUpdate: ({ editor: ed }) => {
      live.attachEditor(ed)
      live.bodyChanged()
      controller.markDirty()
    },
  })
  useEffect(() => {
    if (!editor) return
    live.attachEditor(editor)
    words.current = () => editor.state.doc.textBetween(0, editor.state.doc.content.size, '\n', '\n')
  }, [editor, live])
  useEffect(() => {
    if (editor) setEditableQuietly(editor, !readOnly)
  }, [editor, readOnly])
  useEffect(() => {
    if (editor && takesFocus) editor.commands.focus('start', { scrollIntoView: false })
  }, [editor, takesFocus])
  const pending = snapshot.state === 'error' || controller.hasUnsaved()
  // That a newer version made it is said at the top of the window (SharedView). With text to be copied it is said here,
  // with why: this notice comes before that one, and one is shown at a time.
  // Typed without an account, stored, and not written before they could only read.
  const left = guest && !pending && data.access === 'read' && data.guestEdit !== 'full' ? data.draft?.body : undefined
  const toldAbove = data.newerFormat && !pending
  useEffect(() => {
    // (Without an account nobody can ask the server for what it stored once the page is gone.)
    unsavedRef.current = () =>
      controller.hasUnsaved() || controller.state === 'error' || (guest && controller.hasDraft)
        ? words.current().trim() || null
        : null
    // It is read once more after this has gone: the page is taken off the screen by then.
  }, [controller, unsavedRef, guest])

  // --- what others change ---
  const showContent = (f: Fields, markdown: string, chosen = false) => {
    if (!editor) return
    live.reset(f)
    setFields(f)
    if (chosen) editor.commands.setContent(markdownToDoc(markdown), { emitUpdate: false })
    else showInPlace(editor, markdownToDoc(markdown))
  }
  useEffect(() => {
    reload.bind((fresh) => {
      const plan = planRestore(fresh, null, docToMarkdown, (md) => docToMarkdown(markdownToDoc(md)))
      if (plan.kind === 'file') showContent(fieldsOf(fresh.meta), fresh.body)
      else {
        showContent(plan.content.fields, plan.content.markdown ?? fresh.body)
        live.bodyChanged()
        if (plan.kind === 'conflict') controller.enterConflict(plan.info, false)
      }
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
  useEffect(() => {
    if (rev !== undefined && rev !== controller.page.rev) controller.noticeExternalSave(rev)
  }, [rev, controller])
  const settled = () => {
    setConflictOpen(false)
    setConflict(null)
  }

  // --- the tools, as on a page of a space ---
  const touchPhone = useTouchPhone()
  const { place: barPlace, shell } = useBarPlace(editor, !readOnly)
  const filePickers = useFilePickers(editor, data.attachmentTypes)
  const pickers = guest ? NO_FILES : filePickers
  const keyboardBar = barPlace === 'keyboard'
  const low = useLowView() && shell
  const shellRef = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const [barSlot, setBarSlot] = useState<HTMLDivElement | null>(null)
  useEditBarHeight(barSlot)
  useKeyboardShell(shellRef, scroller, shell, low)
  const { shown, retrying, trying, ask } = useAskedRetry(snapshot, controller.keptHere || !controller.hasUnsaved())
  const saidAway = useSaidAway()
  const { show: showMerge, ...merged } = useMergeNews(
    readOnly || saidAway || shown.state === 'error' || shown.state === 'conflict',
  )
  useEffect(() => {
    mergeShown.bind(showMerge)
    return () => mergeShown.bind(null)
  }, [mergeShown, showMerge])
  const saveState = {
    snapshot: shown,
    draftSafe: !controller.hasUnsaved(),
    kept: controller.keptHere,
    savedAt: controller.savedAt,
    retrying,
    trying,
    merge: merged.news,
  }
  const [statusSlot, setStatusSlot] = useState<HTMLElement | null>(null)
  const name = fields.title.trim() || tps.reader.untitled

  const open = (e: React.MouseEvent) => {
    const a = (e.target as Element).closest('a[href]')
    if (!a || (!readOnly && !e.ctrlKey && !e.metaKey)) return
    const url = now.href(a.getAttribute('href') ?? '', a.getAttribute('title'))
    e.preventDefault()
    if (url === '' || url.startsWith('#')) return
    if (/^\/(s|shared)\//.test(url)) void navigate(url)
    else openAddress(url)
  }

  return (
    <StatusSlot value={setStatusSlot}>
      {!guest && filePickers.inputs}
      {place.dialog}
      {/* (What a refusal left stands over the page, to be copied: LostBar.) */}
      <LeaveQuestion
        asks={losesText(controller)}
        lost={() => {
          keepHere(controller)
          return losesText(controller) ? t.editor.leaveNotKept : null
        }}
        leaves={(from, to) => !isSettingsHop(from, to)}
        agreed={agreed}
      />
      <div
        ref={shellRef}
        data-editor-shell
        data-low={low || undefined}
        className="group/shell flex min-w-0 flex-1 flex-col data-[keyboard-shell]:fixed data-[keyboard-shell]:top-(--kb-top) data-[keyboard-shell]:left-(--kb-left) data-[keyboard-shell]:z-40 data-[keyboard-shell]:h-[calc(var(--vvh)-var(--kb-top))] data-[keyboard-shell]:w-(--kb-width) data-[keyboard-shell]:scroll-mt-(--kb-top) data-[keyboard-shell]:bg-background"
      >
        {!readOnly && <SaveNews {...saveState} />}
        {!readOnly &&
          statusSlot &&
          createPortal(
            <SaveIndicator
              {...saveState}
              onRetry={() => {
                ask()
                place.tryAgain()
                void controller.retry()
              }}
              onOpenConflict={() => setConflictOpen(true)}
              onReading={merged.onReading}
            />,
            statusSlot,
          )}
        {frame(
          name,
          <div
            ref={scroller}
            data-keyboard-scroller
            className="flex min-w-0 flex-1 flex-col group-data-[keyboard-shell]/shell:min-h-0 group-data-[keyboard-shell]/shell:overflow-y-auto group-data-[keyboard-shell]/shell:overscroll-contain"
          >
            <LostBar
              open={readOnly && !toldAbove}
              says={
                data.newerFormat
                  ? t.permissions.newerFormat
                  : data.guestEdit === 'full'
                    ? pending
                      ? tgu.page.pausedText
                      : tgu.page.paused
                    : left
                      ? tgu.page.held
                      : data.readOnly === 'quota'
                        ? tps.editing.quota
                        : pending
                          ? tps.editing.toReadText
                          : tps.editing.toRead
              }
              text={pending ? () => words.current() : left ? () => left : null}
            />
            {editor && !readOnly && !touchPhone && (
              <BarStrip
                under={underPage}
                className={`${editorStrip} sticky top-(--topbar-h) z-10 bg-background/90 backdrop-blur group-data-[keyboard-shell]/shell:top-0`}
                data-away={keyboardBar || undefined}
              >
                <div className={editorToolbarColumn('standard')}>
                  <EditorToolbar editor={editor} pickers={pickers} held={shell} away={keyboardBar} />
                </div>
              </BarStrip>
            )}
            <article data-slot="shared-editor" className="mx-auto w-full max-w-[39rem] min-w-0 flex-1 px-5 pt-8 pb-24">
              <SharedCover at={at} address={data.cover} />
              <header>
                {/* The bar watches the title: it is a heading here as on the page that is only read. */}
                <h1 ref={titleRef} className="min-w-0">
                  {data.editTitle && !readOnly ? (
                    <AutoTextarea
                      value={fields.title}
                      onChange={(v) => {
                        setFields(live.setField('title', v))
                        controller.markDirty()
                      }}
                      onEnter={() => editor?.commands.focus('start')}
                      placeholder={t.editor.titlePlaceholder}
                      label={t.editor.titlePlaceholder}
                      className="pb-title"
                    />
                  ) : (
                    <span
                      // (What stands for a missing title is not printed.)
                      className={`pb-title block [overflow-wrap:anywhere] ${fields.title.trim() ? '' : 'print:hidden'}`}
                      title={readOnly ? undefined : tps.editing.titleFixed}
                    >
                      {name}
                    </span>
                  )}
                </h1>
                <Updated at={controller.page.updated} viewOnly={data.access === 'read'} />
              </header>
              {editor && (
                <div onClick={open}>
                  <EditorContent editor={editor} className="relative [overflow-wrap:anywhere]" />
                  {!readOnly && (
                    <>
                      <SelectionBubble editor={editor} bar={shell} />
                      <LinkPopover editor={editor} />
                      <ImagePopover editor={editor} />
                      <TableControls editor={editor} />
                      <EditorTools editor={editor} bar={keyboardBar ? barSlot : null} shell={shell} pickers={pickers} />
                    </>
                  )}
                </div>
              )}
            </article>
            {after}
          </div>,
        )}
        <div ref={setBarSlot} className="shrink-0 empty:hidden" />
      </div>
      {/* (Without an account there is nothing to choose once they can only read: their text is offered to be copied.) */}
      {conflict && (!guest || may) && (
        <ConflictDialog
          open={conflictOpen}
          onOpenChange={setConflictOpen}
          info={conflict}
          onKeepMine={() => {
            settled()
            void controller.keepMine()
          }}
          onUseTheirs={() => {
            settled()
            controller.useTheirs((v) => showContent(fieldsOf(v.meta, controller.page.meta), v.body, true))
          }}
        />
      )}
    </StatusSlot>
  )
}
