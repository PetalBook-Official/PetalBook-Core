// The history of a page, opened from the editor: a list of its versions, one
// compared with another on the rendered page (or as plain Markdown lines), and
// a way back to one of them.
//
// While this is open the editor is not shown (it stays mounted underneath,
// hidden and inert) so there is never a question which of the two is being
// looked at, and nothing is sent to the server because of it: the page's own
// save state is only read.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ChevronDown, ChevronUp, History, ListTree, RotateCcw } from 'lucide-react'
import { useHistory, useMembers, useVersion } from '@/api/hooks'
import type { HistoryItem } from '@/api/types'
import { historyItems } from './historyItems'
import type { SaveState } from '@/editor/saveController'
import { diffLines, diffVersions, type DiffResult, type VersionContent } from '@/diff'
import { tintDiff, type Tinted } from '@/diff/attribute'
import { editorColors } from '@/diff/colors'
import { MAX_RANGE } from '@/diff/range'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { BarStrip } from '@/components/layout/BarStrip'
import { underWindow } from '@/lib/scrolledUnder'
import { Arrive, Reveal, useOpening } from '@/components/ui/motion'
import { NativeSelect } from '@/components/ui/native-select'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { ErrorState, Spinner } from '@/components/common'
import { useIsMobile } from '@/hooks/use-mobile'
import { useLayer } from '@/lib/layers'
import { useMainBelow } from '@/hooks/use-main-width'
import { absoluteTime, clockTime, shortDate } from '@/lib/time'
import { t } from '@/i18n'
import { errorText } from '@/lib/storageErrors'
import { DiffView, changeStops } from './DiffView'
import { whenText } from './diffExtension'
import { CURRENT_EDITOR, stepsOf, useEditorAttribution } from './useEditorAttribution'
import { HeaderChanges } from './HeaderChanges'
import { RawDiff } from './RawDiff'
import { VersionList, describeVersion } from './VersionList'
import { HISTORY_COLUMN } from '@/components/layout/frames'

type Mode = 'previous' | 'current' | 'pick'
const CURRENT = 'current'
// The width of the main column from which the list of versions sits beside the page (46rem): what the column has
// at a 768px screen, the breakpoint it followed before, less a scroll bar.
const LIST_BESIDE = 736

export interface HistoryModeProps {
  space: string
  pageId: string
  // The folder of the page, which relative image addresses are resolved against.
  folder?: string
  // The editor's content as it is now (unsaved text included), read when the panel opens.
  getCurrent: () => VersionContent
  saveState: SaveState
  onClose: () => void
  // Puts a version in the editor as an ordinary edit. `saveFirst`: write what is
  // there as a version before replacing it. Resolves to whether it was done.
  onRestore: (version: VersionContent, saveFirst: boolean, when: string) => Promise<boolean>
  // The person may look at versions but not change the page: no way to go back to one.
  readOnly?: boolean
}

// undefined: still loading; null: nothing there (before the first version, or a deletion).
type Content = VersionContent | null | undefined

const when = (iso: string) => absoluteTime(iso).replace(/:\d{2}$/, '')
// Short enough for a phone's title row.
const whenShort = (iso: string) => {
  const d = new Date(iso)
  return `${shortDate(d)} ${clockTime(d)}`
}

function useContent(space: string, pageId: string, item: HistoryItem | null) {
  const q = useVersion(space, pageId, item && item.change !== 'delete' ? item.commit : null)
  const content = useMemo<Content>(() => {
    if (!item || item.change === 'delete') return null
    return q.data ? { meta: q.data.meta, body: q.data.body } : undefined
  }, [item, q.data])
  return { content, error: q.isError ? q.error : null, retry: () => void q.refetch() }
}

// The versions after `base` up to `target` (or up to the newest, for the page as it is now), oldest first: the ones
// whose editors a comparison is colored by.
function rangeOf(
  items: HistoryItem[],
  base: HistoryItem | null,
  target: HistoryItem | null,
  toCurrent: boolean,
): HistoryItem[] {
  const to = toCurrent ? 0 : target ? items.indexOf(target) : -1
  const from = base ? items.indexOf(base) : items.length
  if (to < 0 || from < 0 || to >= from) return []
  return items.slice(to, from).reverse()
}

interface Colored {
  tinted: Tinted
  // By editor index: what the legend shows.
  editors: { name: string; color: number; inserted: number; deleted: number }[]
}

export default function HistoryMode({
  space,
  pageId,
  folder = '',
  getCurrent,
  saveState,
  onClose,
  onRestore,
  readOnly = false,
}: HistoryModeProps) {
  // The list goes beside the page while the main column has room for it (48rem), and behind a button that opens it
  // in a sheet while it has not: one condition decides both, so exactly one of them is there at any width.
  const phone = useIsMobile()
  const narrow = useMainBelow(LIST_BESIDE)
  const isMobile = phone || narrow
  const history = useHistory(space, pageId, true)
  const items = useMemo(() => historyItems(history.data?.pages), [history.data])
  const [current] = useState<VersionContent>(getCurrent)

  const [picked, setPicked] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>('previous')
  const [pick, setPick] = useState<{ from: string; to: string }>({ from: '', to: CURRENT })
  const [view, setView] = useState<'rendered' | 'raw'>('rendered')
  const [listOpen, setListOpen] = useState(false)
  const [restoreOpen, setRestoreOpen] = useState(false)
  const [restoring, setRestoring] = useState(false)

  // The newest version is looked at first: the one that was newest when the list
  // arrived. A refetch that brings a newer one does not change what is being
  // looked at.
  const [initial, setInitial] = useState<string | null>(null)
  if (initial === null && items[0]) setInitial(items[0].commit)
  const selected = picked ?? initial ?? items[0]?.commit ?? null
  const selIndex = items.findIndex((i) => i.commit === selected)
  const selItem: HistoryItem | null = items[selIndex] ?? null
  const previous: HistoryItem | undefined = items[selIndex + 1]

  // The version before the selected one is the next in the list; if the list
  // has not got that far yet it is fetched.
  const waitingForOlder = mode === 'previous' && selIndex >= 0 && !previous && history.hasNextPage
  const { fetchNextPage, isFetchingNextPage } = history
  // Asked once per version looked at: a fetch that keeps failing is not repeated
  // for ever (the list shows the error and its retry).
  const askedFor = useRef<string | null>(null)
  useEffect(() => {
    if (!waitingForOlder || isFetchingNextPage || askedFor.current === selected) return
    askedFor.current = selected
    void fetchNextPage()
  }, [waitingForOlder, isFetchingNextPage, fetchNextPage, selected])

  // The two sides of the comparison.
  const byCommit = (c: string) => items.find((i) => i.commit === c) ?? null
  const [baseItem, targetItem, targetIsCurrent] = ((): [HistoryItem | null, HistoryItem | null, boolean] => {
    if (mode === 'previous') return [previous ?? null, selItem, false]
    if (mode === 'current') return [selItem, null, true]
    const from = byCommit(pick.from || previous?.commit || '')
    const to = pick.to === CURRENT ? null : byCommit(pick.to)
    // The older one goes on the left, whichever way round they were chosen.
    if (from && to && items.indexOf(from) < items.indexOf(to)) return [to, from, false]
    return [from, to, pick.to === CURRENT]
  })()
  const base = useContent(space, pageId, baseItem)
  const target = useContent(space, pageId, targetItem)
  const baseContent: Content = waitingForOlder ? undefined : base.content
  const targetContent: Content = targetIsCurrent ? current : target.content
  const loadError = base.error ?? target.error

  const result = useMemo<DiffResult | null>(
    () => (baseContent === undefined || targetContent === undefined ? null : diffVersions(baseContent, targetContent)),
    [baseContent, targetContent],
  )
  const lines = useMemo(
    () =>
      view === 'raw' && baseContent !== undefined && targetContent !== undefined
        ? diffLines(baseContent?.body ?? '', targetContent?.body ?? '')
        : null,
    [view, baseContent, targetContent],
  )

  // --- who made the changes (a comparison across versions by several people) ---
  const range = useMemo(
    () => rangeOf(items, baseItem, targetItem, targetIsCurrent),
    [items, baseItem, targetItem, targetIsCurrent],
  )
  const several = stepsOf(range).several
  const attribution = useEditorAttribution({
    space,
    pageId,
    base: baseContent === undefined ? undefined : { commit: baseItem?.commit ?? null, content: baseContent },
    versions: range,
    current: targetIsCurrent ? current : null,
  })
  // The author of a version is a name; a member of the space with that name (and no other) gives the id the color
  // is made from, the same as their avatar's.
  const members = useMembers(space, several)
  const colored = useMemo<Colored | null>(() => {
    if (attribution.status !== 'ready' || !result || (several && members.isPending)) return null
    const people = attribution.result.editors.map((key) => {
      const name = key === CURRENT_EDITOR ? t.history.currentContent : key
      const same = key === CURRENT_EDITOR ? [] : (members.data?.members ?? []).filter((m) => m.name === key)
      return { name, id: same.length === 1 ? same[0].userId : undefined }
    })
    const colors = editorColors(people)
    const tinted = tintDiff(
      result.doc,
      attribution.result.attribution,
      people.map((p, i) => ({ name: p.name, color: colors[i] })),
    )
    if (!tinted) return null
    const editors = people.map((p, i) => ({ name: p.name, color: colors[i], ...tinted.tally[i] }))
    // One person's changes alone look as they always did.
    if (editors.filter((e) => e.inserted + e.deleted > 0).length < 2) return null
    return { tinted, editors }
  }, [attribution, result, several, members.isPending, members.data])
  const [only, setOnly] = useState<{ key: string; editor: number } | null>(null)
  const rangeKey = `${baseItem?.commit ?? ''}>${targetItem?.commit ?? ''}${targetIsCurrent ? '>current' : ''}`
  const editor = colored && only && only.key === rangeKey ? only.editor : null
  const shownDoc = colored?.tinted.doc ?? result?.doc

  // Whether there is anything to say about the colors that are not there (EditorsNote).
  const noted = ['tooMany', 'failed', 'loading'].includes(attribution.status) || (several && members.isPending)
  // Another version or another way of comparing, when both are at hand, fades in.
  const compared = useOpening<HTMLDivElement>(`${mode} ${view} ${rangeKey}`)

  // --- jumping between changes ---
  const [stops, setStops] = useState<HTMLElement[][]>([])
  const [at, setAt] = useState(-1)
  // The change last jumped to or tapped: who made it, and when.
  const [span, setSpan] = useState<{ kind: string; who: string; at: string } | null>(null)
  const onSpan = useCallback((el: HTMLElement | null) => {
    setSpan(el?.dataset.who ? { kind: el.dataset.diff ?? 'ins', who: el.dataset.who, at: el.dataset.at ?? '' } : null)
  }, [])
  const onRendered = useCallback(
    (root: HTMLElement | null) => {
      setStops(root ? changeStops(root, editor) : [])
      setAt(-1)
      setSpan(null)
    },
    [editor],
  )
  const goTo = (delta: 1 | -1) => {
    if (stops.length === 0) return
    const next = at < 0 ? (delta > 0 ? 0 : stops.length - 1) : (at + delta + stops.length) % stops.length
    for (const group of stops) for (const el of group) el.classList.remove('pb-diff-current')
    for (const el of stops[next]) el.classList.add('pb-diff-current')
    stops[next][0].scrollIntoView({
      block: 'center',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
    setAt(next)
    onSpan(stops[next][0])
  }

  // So does the phone's back.
  useLayer(true, onClose)
  // Escape leaves history (a dialog or the list sheet handles its own first).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !restoreOpen && !listOpen) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, restoreOpen, listOpen])

  // --- picking ---
  const select = (commit: string) => {
    setPicked(commit)
    setListOpen(false)
  }
  const chooseMode = (m: Mode) => {
    if (m === 'pick') setPick({ from: previous?.commit ?? '', to: selected ?? CURRENT })
    setMode(m)
  }

  // --- restoring ---
  const subject = useContent(space, pageId, selItem)
  const subjectResult = useMemo(
    () => (restoreOpen && subject.content ? diffVersions(subject.content, current) : null),
    [restoreOpen, subject.content, current],
  )
  const conflict = saveState === 'conflict'
  const unsaved = !conflict && saveState !== 'saved'
  const canRestore = !!selItem && selItem.change !== 'delete' && !!subject.content

  const restore = async (saveFirst: boolean) => {
    if (!subject.content || !selItem) return
    setRestoring(true)
    const done = await onRestore(subject.content, saveFirst, when(selItem.time)).catch(() => false)
    setRestoring(false)
    if (done) setRestoreOpen(false)
  }

  // --- what is shown ---
  const counts = result?.stats
  const status = (() => {
    if (history.isPending) return 'loading'
    if (history.isError) return 'error'
    if (items.length === 0) return 'empty'
    return 'ok'
  })()

  const versionList = (showTitle: boolean) => (
    <VersionList
      showTitle={showTitle}
      items={items}
      selected={selected}
      onSelect={select}
      hasMore={!!history.hasNextPage}
      loadingMore={history.isFetchingNextPage}
      onLoadMore={() => void history.fetchNextPage()}
      onRefresh={() => void history.refetch()}
      refreshing={history.isRefetching && !history.isFetchingNextPage}
    />
  )

  const pickOptions = (withCurrent: boolean) => (
    <>
      {withCurrent && (
        <option value={CURRENT}>
          {saveState === 'saved' ? t.history.currentContent : t.history.currentContentUnsaved}
        </option>
      )}
      {items.map((i) => (
        <option key={i.commit} value={i.commit}>
          {when(i.time)} · {i.author} · {describeVersion(i, undefined).kind}
        </option>
      ))}
    </>
  )

  return (
    <div className="flex min-h-0 flex-1">
      <div className="min-w-0 flex-1">
        {/* Only this row stays in view: on a phone there is no room for more. */}
        <BarStrip under={underWindow} className="bar-clear sticky top-(--topbar-h) z-20 bg-background/95 backdrop-blur">
          <div className={`${HISTORY_COLUMN} flex items-center gap-2 py-2`}>
            <Button variant="outline" size="sm" onClick={onClose}>
              <ArrowLeft />
              {t.history.back}
            </Button>
            <div className="flex min-w-0 flex-1 items-center gap-1.5 text-sm">
              <History className="size-4 shrink-0 text-muted-foreground" />
              <h1 className="truncate font-medium @max-xl:sr-only">
                {selItem ? `${whenShort(selItem.time)} · ${selItem.author}` : t.history.open}
              </h1>
            </div>
            {view === 'rendered' && result && stops.length > 0 && (
              <div className="flex shrink-0 items-center gap-0.5">
                <span className="mr-1 hidden text-xs text-muted-foreground tabular-nums @xl:inline" aria-live="polite">
                  {at >= 0 ? t.history.changePosition(at + 1, stops.length) : ''}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => goTo(-1)}
                  aria-label={t.history.prevChange}
                  title={t.history.prevChange}
                >
                  <ChevronUp />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => goTo(1)}
                  aria-label={t.history.nextChange}
                  title={t.history.nextChange}
                >
                  <ChevronDown />
                </Button>
              </div>
            )}
            {isMobile && (
              <Button variant="outline" size="sm" onClick={() => setListOpen(true)}>
                <ListTree />
                {t.history.openList(items.length)}
              </Button>
            )}
          </div>
        </BarStrip>

        {/* While the versions are read the choices have their room, on as many lines as they take, and are not there. */}
        {(status === 'ok' || status === 'loading') && (
          <div
            key={status}
            aria-hidden={status === 'loading' || undefined}
            className={`${HISTORY_COLUMN} flex flex-wrap items-end gap-x-4 gap-y-2 pt-3 ${status === 'loading' ? 'invisible' : 'pb-fade'}`}
          >
            <label className="grid gap-1 text-xs text-muted-foreground">
              {t.history.compareWith}
              <NativeSelect
                value={mode}
                onChange={(e) => chooseMode(e.target.value as Mode)}
                className="w-auto min-w-36"
              >
                <option value="previous">{t.history.modes.previous}</option>
                <option value="current">{t.history.modes.current}</option>
                <option value="pick">{t.history.modes.pick}</option>
              </NativeSelect>
            </label>
            {mode === 'pick' && (
              <>
                <label className="grid min-w-0 gap-1 text-xs text-muted-foreground pb-fade">
                  {t.history.from}
                  <NativeSelect
                    value={pick.from}
                    onChange={(e) => setPick((p) => ({ ...p, from: e.target.value }))}
                    className="w-auto max-w-56"
                  >
                    {pickOptions(false)}
                  </NativeSelect>
                </label>
                <label className="grid min-w-0 gap-1 text-xs text-muted-foreground pb-fade">
                  {t.history.to}
                  <NativeSelect
                    value={pick.to}
                    onChange={(e) => setPick((p) => ({ ...p, to: e.target.value }))}
                    className="w-auto max-w-56"
                  >
                    {pickOptions(true)}
                  </NativeSelect>
                </label>
              </>
            )}
            <div role="group" aria-label={t.history.view} className="flex items-center gap-1">
              <Button
                variant={view === 'rendered' ? 'secondary' : 'ghost'}
                size="sm"
                aria-pressed={view === 'rendered'}
                onClick={() => setView('rendered')}
              >
                {t.history.rendered}
              </Button>
              <Button
                variant={view === 'raw' ? 'secondary' : 'ghost'}
                size="sm"
                aria-pressed={view === 'raw'}
                onClick={() => setView('raw')}
              >
                {t.history.raw}
              </Button>
            </div>
            {!readOnly && (
              <Button
                size="sm"
                className="ml-auto"
                disabled={!canRestore || restoring}
                onClick={() => setRestoreOpen(true)}
                title={selItem ? t.history.restoreAt(when(selItem.time)) : undefined}
              >
                <RotateCcw />
                {t.history.restore}
              </Button>
            )}
          </div>
        )}

        <div className={`${HISTORY_COLUMN} pt-5`}>
          <p className="mb-4 text-xs text-muted-foreground">{t.history.banner}</p>
          <Arrive
            waiting={
              status === 'loading' && (
                <p role="status" className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
                  <Spinner />
                  {t.history.loading}
                </p>
              )
            }
          >
            {status === 'error' && (
              <ErrorState
                error={history.error}
                message={t.fmt.labeled(t.history.loadFailed, errorText(history.error))}
                onRetry={() => {
                  askedFor.current = null
                  void history.refetch()
                }}
              />
            )}
            {status === 'empty' && (
              <div className="py-12 text-center">
                <p className="text-sm">{t.history.empty}</p>
                <p className="mt-1 text-xs text-muted-foreground">{t.history.emptyHint}</p>
              </div>
            )}
            {status === 'ok' && (
              <>
                <Summary
                  mode={mode}
                  item={selItem}
                  kind={selItem ? describeVersion(selItem, items[selIndex + 1]).kind : ''}
                  base={baseItem}
                  targetIsCurrent={targetIsCurrent}
                  counts={counts}
                />
                <Reveal open={view === 'rendered'}>
                  <Legend />
                </Reveal>
                <Reveal open={view === 'rendered' && !!colored}>
                  {colored && (
                    <EditorLegend
                      editors={colored.editors}
                      only={editor}
                      onOnly={(i) => setOnly(i === null || i === editor ? null : { key: rangeKey, editor: i })}
                      span={span}
                    />
                  )}
                </Reveal>
                <Reveal open={view === 'rendered' && several && !colored && noted}>
                  <EditorsNote status={attribution.status} members={members.isPending} />
                </Reveal>
                {loadError && (
                  <ErrorState
                    error={loadError}
                    message={t.fmt.labeled(t.history.versionFailed, loadError.message)}
                    onRetry={() => {
                      base.retry()
                      target.retry()
                    }}
                  />
                )}
                <Arrive
                  waiting={
                    !loadError &&
                    !result && (
                      <p role="status" className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
                        <Spinner />
                        {waitingForOlder ? t.history.olderMissing : t.history.loadingVersion}
                      </p>
                    )
                  }
                >
                  {!loadError && result && (
                    <div ref={compared} className="mt-4">
                      <HeaderChanges changes={result.header} />
                      {view === 'rendered' ? (
                        <>
                          {result.identical && (
                            <p className="mb-4 rounded-md border bg-muted/40 px-3 py-2 text-sm">
                              {selItem?.change === 'move' && mode === 'previous'
                                ? t.history.onlyMoved
                                : t.history.identical}
                            </p>
                          )}
                          <DiffView
                            doc={shownDoc ?? result.doc}
                            label={t.history.open}
                            onRendered={onRendered}
                            onSpan={onSpan}
                            editor={editor}
                            space={space}
                            folder={folder}
                          />
                        </>
                      ) : (
                        lines && <RawDiff diff={lines} />
                      )}
                    </div>
                  )}
                </Arrive>
              </>
            )}
          </Arrive>
        </div>
      </div>

      {!isMobile && (
        <aside
          aria-label={t.history.list}
          className="sticky top-(--topbar-h) h-[calc(100svh-var(--topbar-h))] w-72 shrink-0 self-start overflow-y-auto border-l @min-[46rem]:w-80"
        >
          <Arrive
            waiting={
              status === 'loading' && <div className="p-3 text-xs text-muted-foreground">{t.history.loading}</div>
            }
          >
            {status === 'ok' && versionList(true)}
          </Arrive>
        </aside>
      )}

      {isMobile && (
        <Sheet open={listOpen} onOpenChange={setListOpen}>
          <SheetContent
            side="right"
            showCloseButton
            className="w-full data-[side=right]:w-full data-[side=right]:sm:max-w-none"
          >
            <SheetHeader className="border-b">
              <SheetTitle>{t.history.list}</SheetTitle>
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-y-auto">{versionList(false)}</div>
          </SheetContent>
        </Sheet>
      )}

      <RestoreDialog
        open={restoreOpen}
        onOpenChange={setRestoreOpen}
        busy={restoring}
        item={selItem}
        conflict={conflict}
        unsaved={unsaved}
        same={!!subjectResult?.identical}
        onRestore={(saveFirst) => void restore(saveFirst)}
      />
    </div>
  )
}

function Summary({
  mode,
  item,
  kind,
  base,
  targetIsCurrent,
  counts,
}: {
  mode: Mode
  item: HistoryItem | null
  kind: string
  base: HistoryItem | null
  targetIsCurrent: boolean
  counts: DiffResult['stats'] | undefined
}) {
  if (!item) return null
  const against = mode === 'previous' ? (base ? when(base.time) : null) : null
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
      <span className="font-medium">{`${when(item.time)} · ${item.author} · ${kind}`}</span>
      {mode === 'previous' && (
        <span className="text-muted-foreground">
          {against ? t.fmt.labeled(t.history.modes.previous, against) : t.history.firstVersion}
        </span>
      )}
      {mode === 'current' && <span className="text-muted-foreground">{t.history.modes.current}</span>}
      {mode === 'pick' && (
        <span className="text-muted-foreground">{targetIsCurrent ? t.history.currentContent : ''}</span>
      )}
      {counts && (
        <span
          className="ml-auto font-medium tabular-nums"
          aria-label={t.history.counts(counts.changes, counts.inserted, counts.deleted)}
        >
          {counts.changes === 0
            ? t.history.changes(0)
            : `${t.history.changes(counts.changes)} · ${t.history.countsShort(counts.inserted, counts.deleted)}`}
          {counts.formatted > 0 && ` · ${t.history.formatChanges(counts.formatted)}`}
        </span>
      )}
    </div>
  )
}

// The editors of a comparison across versions, each in the color its changes are drawn in, with what they added and
// removed. A button each: it shows only that editor's changes (and the jump between changes visits only those).
function EditorLegend({
  editors,
  only,
  onOnly,
  span,
}: {
  editors: Colored['editors']
  only: number | null
  onOnly: (i: number | null) => void
  span: { kind: string; who: string; at: string } | null
}) {
  const h = t.history
  return (
    <div className="mt-2">
      <ul aria-label={h.editorsLegend} className="flex flex-wrap gap-x-2 gap-y-1 text-xs">
        {editors.map((e, i) =>
          e.inserted + e.deleted === 0 ? null : (
            <li key={i} className="min-w-0">
              <button
                type="button"
                aria-pressed={only === i}
                title={only === i ? h.editorFilterOff(e.name) : h.editorFilterOn(e.name)}
                onClick={() => onOnly(i)}
                className={`pb-ed pb-ed-${e.color} flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-secondary aria-pressed:font-medium`}
              >
                <span className="pb-ed-swatch" aria-hidden="true" />
                <span className="min-w-0 truncate">{e.name}</span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {h.editorTally(e.inserted, e.deleted)}
                </span>
              </button>
            </li>
          ),
        )}
      </ul>
      <p role="status" className="mt-1.5 min-h-4 text-xs text-muted-foreground">
        {span ? h.spanInfo(span.kind, span.who, whenText(span.at)) : ''}
      </p>
    </div>
  )
}

// Why a comparison across versions by several people is not colored, or that it is being worked out.
function EditorsNote({ status, members }: { status: string; members: boolean }) {
  const h = t.history
  if (status === 'tooMany')
    return (
      <p role="status" className="mt-2 text-xs text-muted-foreground">
        {h.editorsTooMany(MAX_RANGE)}
      </p>
    )
  if (status === 'failed')
    return (
      <p role="status" className="mt-2 text-xs text-muted-foreground">
        {h.editorsFailed}
      </p>
    )
  if (status === 'loading' || (status === 'ready' && members))
    return (
      <p role="status" className="mt-2 flex items-center gap-2 text-xs text-muted-foreground pb-late">
        <Spinner />
        {h.editorsLoading}
      </p>
    )
  return null
}

// What the colors and lines mean, each shown the way it is drawn.
function Legend() {
  return (
    <ul aria-label={t.history.legend} className="pb-diff-sample mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
      <li>
        <ins>{t.history.added}</ins>
      </li>
      <li>
        <del>{t.history.removed}</del>
      </li>
      <li>
        <span className="pb-diff-fmt">{t.history.formatted}</span>
      </li>
      <li>
        <span className="pb-diff-move">{t.history.legendMoved}</span>
      </li>
    </ul>
  )
}

function RestoreDialog({
  open,
  onOpenChange,
  busy,
  item,
  conflict,
  unsaved,
  same,
  onRestore,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  busy: boolean
  item: HistoryItem | null
  conflict: boolean
  unsaved: boolean
  same: boolean
  onRestore: (saveFirst: boolean) => void
}) {
  const h = t.history
  // Which of the two ways to restore was taken: its button shows the wait.
  const [savedFirst, setSavedFirst] = useState(false)
  const info = conflict ? h.restoreConflict : same ? h.restoreSame : null
  return (
    <AlertDialog open={open} busy={busy} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{h.restoreTitle}</AlertDialogTitle>
          <AlertDialogDescription>
            {info ?? (item ? h.restoreDescription(when(item.time), item.author) : '')}
          </AlertDialogDescription>
          {!info && unsaved && <p className="text-sm font-medium text-warning">{h.restoreUnsaved}</p>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          {info ? (
            <AlertDialogCancel>{h.restoreClose}</AlertDialogCancel>
          ) : (
            <>
              <AlertDialogCancel disabled={busy}>{h.restoreCancel}</AlertDialogCancel>
              {unsaved ? (
                <>
                  <Button
                    variant="outline"
                    busy={busy && !savedFirst && h.restoreDiscard}
                    disabled={busy}
                    onClick={() => {
                      setSavedFirst(false)
                      onRestore(false)
                    }}
                  >
                    {h.restoreDiscard}
                  </Button>
                  <Button
                    busy={busy && savedFirst && h.restoreSaveFirst}
                    disabled={busy}
                    onClick={() => {
                      setSavedFirst(true)
                      onRestore(true)
                    }}
                    title={h.restoreSaveFirstHint}
                  >
                    {h.restoreSaveFirst}
                  </Button>
                </>
              ) : (
                <Button busy={busy && h.restoreConfirm} onClick={() => onRestore(false)}>
                  {h.restoreConfirm}
                </Button>
              )}
            </>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
