import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ChevronRight, FileText, Hash } from 'lucide-react'
import { spaceApi } from '@/api/client'
import { keys, usePageHeadings } from '@/api/hooks'
import type { PageHeading, PageSummary } from '@/api/types'
import { useDebounced } from '@/lib/useDebounced'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { DraftMark } from '@/components/files/DraftMark'
import { withDrafts } from '@/components/search/searchModel'
import { useAtCursor } from './atCursor'
import { rowId as rowIdOf, useEditorListbox } from './editorListbox'
import { insertPageLink, pickerOf } from './pageLinkTrigger'

const LIMIT = 8

// The list that opens at the cursor after `[[`: the pages whose title has what was typed (the
// recent ones before anything is), chosen with the arrow keys and Enter, or the pointer. A page's
// headings are offered too, to link to one of them (`path#anchor`): → on a page (or the button on its row, or
// typing `#` after the title) shows them, ← or Esc comes back.
export function PageLinkPicker({
  editor,
  space,
  pageId,
  getFolder,
}: {
  editor: Editor
  space: string
  pageId: string
  getFolder: () => string
}) {
  const storage = pickerOf(editor)
  const trigger = useSyncExternalStore(
    (cb) => {
      storage.listeners.add(cb)
      return () => void storage.listeners.delete(cb)
    },
    () => storage.trigger,
  )
  return trigger ? (
    <Open
      editor={editor}
      space={space}
      pageId={pageId}
      getFolder={getFolder}
      from={trigger.from}
      to={trigger.to}
      query={trigger.query}
    />
  ) : null
}

const labelOf = (p: PageSummary) => p.title || p.label || t.editor.untitled

// What the list shows: a page, or (after → on one) the page as a whole and its headings.
type Row =
  | { kind: 'page'; p: PageSummary }
  | { kind: 'whole'; p: PageSummary }
  | { kind: 'heading'; p: PageSummary; h: PageHeading }

// The headings that have the filter in their text or their anchor (all of them with no filter).
export function headingsMatching(hs: readonly PageHeading[], filter: string): PageHeading[] {
  const f = filter.trim().toLowerCase()
  return f ? hs.filter((h) => h.text.toLowerCase().includes(f) || h.anchor.includes(f)) : [...hs]
}

function Open({
  editor,
  space,
  pageId,
  getFolder,
  from,
  to,
  query,
}: {
  editor: Editor
  space: string
  pageId: string
  getFolder: () => string
  from: number
  to: number
  query: string
}) {
  const storage = pickerOf(editor)
  // `暮雪#小`: the title before the #, the heading's words after it.
  const hash = query.indexOf('#')
  const pageQuery = hash >= 0 ? query.slice(0, hash) : query
  const headingFilter = hash >= 0 ? query.slice(hash + 1) : ''
  const q = useDebounced(pageQuery.trim(), 120)
  const found = useQuery({
    queryKey: [...keys.pages(space), 'link-picker', q],
    queryFn: ({ signal }) =>
      spaceApi(space).listPages({ ...(q ? { q, in: 'title' as const } : {}), limit: LIMIT + 1 }, signal),
    enabled: space !== '',
    placeholderData: keepPreviousData,
    staleTime: 5_000,
  })
  // The page itself is not a target. What only a draft matches comes after the pages and has room of its own: up to half
  // of the list where the pages would fill it. A page whose title is what was typed is always listed.
  const items = useMemo(() => {
    const all = withDrafts(found.data?.items ?? [], found.data?.drafts).filter((p) => p.id !== pageId)
    const drafts = all.filter((p) => p.draftOnly)
    const pages = all.filter((p) => !p.draftOnly)
    const room = LIMIT - Math.min(drafts.length, LIMIT / 2)
    const exact = pages.slice(room).find((p) => p.title?.toLowerCase() === q.toLowerCase())
    return [...pages.slice(0, exact ? room - 1 : room), ...(exact ? [exact] : []), ...drafts].slice(0, LIMIT)
  }, [found.data, pageId, q])
  const [active, setActive] = useState(0)
  // The page whose headings are shown, once → was pressed on it.
  const [drilled, setDrilled] = useState<PageSummary | null>(null)
  const [prevQuery, setPrevQuery] = useState(q)
  if (prevQuery !== q) {
    setPrevQuery(q)
    setActive(0)
  }
  // A `#` in what was typed asks for the headings of the first page found.
  const shown = drilled ?? (hash >= 0 ? items[0] : undefined)
  // The list is another one when the headings of a page come or go: the choice starts at its top.
  const stage = shown?.id ?? ''
  const [prevStage, setPrevStage] = useState(stage)
  if (prevStage !== stage) {
    setPrevStage(stage)
    setActive(0)
  }
  const headings = usePageHeadings(shown?.id ?? '', shown !== undefined)
  const rows = useMemo<Row[]>(() => {
    if (!shown) return items.map((p) => ({ kind: 'page', p }))
    const hs = headingsMatching(headings.data?.items ?? [], headingFilter)
    return [{ kind: 'whole', p: shown } as Row, ...hs.map((h) => ({ kind: 'heading', p: shown, h }) as Row)]
  }, [items, shown, headings.data, headingFilter])
  const index = Math.min(active, Math.max(rows.length - 1, 0))
  const base = useId()

  const drill = (p: PageSummary) => {
    setDrilled(p)
    setActive(0)
  }
  const back = () => {
    setDrilled(null)
    setActive(0)
  }
  const choose = (r: Row) =>
    insertPageLink(editor, { from, to }, getFolder(), {
      id: r.p.id,
      path: r.p.path,
      label: r.kind === 'heading' ? `${labelOf(r.p)} › ${r.h.text}` : labelOf(r.p),
      ...(r.kind === 'heading' ? { anchor: r.h.anchor } : {}),
    })

  // The keys go to the list while it is open.
  useEffect(() => {
    storage.setKeyHandler((e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return false
      if (e.key === 'Escape') {
        // From the headings Esc goes back to the pages; from the pages it closes.
        if (drilled) back()
        else storage.dismiss()
        return true
      }
      if (e.key === 'ArrowRight' && !drilled && hash < 0 && rows[index]?.kind === 'page') {
        drill(rows[index].p)
        return true
      }
      if (e.key === 'ArrowLeft' && drilled) {
        back()
        return true
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (rows.length === 0) return true
        setActive((i) => (Math.min(i, rows.length - 1) + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length)
        return true
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        const r = rows[index]
        // Nothing to choose yet: Enter is not swallowed, so the line is not lost either.
        if (!r) return e.key === 'Tab'
        choose(r)
        return true
      }
      return false
    })
    return () => storage.setKeyHandler(null)
  })

  // The editor keeps the focus; the list says which row is chosen.
  const rowId = (i: number) => rowIdOf(base, i)
  const listId = `${base}-list`
  useEditorListbox(editor, listId, rows.length > 0 ? rowId(index) : undefined)

  // At the cursor (atCursor.ts).
  const pos = useAtCursor(editor, to)

  // The row that is chosen stays in view: the list may have less height than its rows.
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [index])

  return createPortal(
    <div
      className="fixed z-50 flex w-[min(22rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10"
      style={pos?.style ?? { left: 8, top: 56 }}
      data-tight={pos?.tight || undefined}
      // Pressing on the list must not take the focus from the text.
      onMouseDown={(e) => e.preventDefault()}
      data-testid="page-link-picker"
    >
      <div
        id={listId}
        ref={list}
        role="listbox"
        aria-label={shown ? t.pageLinks.headingsLabel(labelOf(shown)) : t.pageLinks.pickerLabel}
        className="max-h-72 min-h-0 overflow-y-auto p-1"
      >
        {rows.map((r, i) => (
          <div
            key={r.kind === 'heading' ? `${r.p.id}#${r.h.anchor}` : `${r.kind}:${r.p.id}`}
            id={rowId(i)}
            role="option"
            aria-selected={i === index}
            data-row={r.kind}
            className={cn(
              'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm',
              i === index && 'bg-accent text-accent-foreground',
            )}
            style={r.kind === 'heading' ? { paddingLeft: `${0.5 + Math.min(r.h.level - 1, 3) * 0.75}rem` } : undefined}
            onMouseMove={() => i !== index && setActive(i)}
            onClick={() => choose(r)}
          >
            {r.kind === 'heading' ? (
              <Hash className="size-4 shrink-0 text-muted-foreground" />
            ) : (
              <FileText className="size-4 shrink-0 text-muted-foreground" />
            )}
            <span className="min-w-0 flex-1 truncate">
              {r.kind === 'heading'
                ? r.h.text
                : r.kind === 'whole'
                  ? t.pageLinks.headingsWhole(labelOf(r.p))
                  : labelOf(r.p)}
            </span>
            {r.kind === 'page' && <DraftMark page={r.p} />}
            {r.kind === 'page' && r.p.folder && (
              <span className="max-w-[40%] shrink-0 truncate text-xs text-muted-foreground">{r.p.folder}</span>
            )}
            {r.kind === 'page' && (
              // For the pointer: the keyboard has →.
              <button
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                data-testid="page-link-headings"
                title={t.pageLinks.headingsOpen(labelOf(r.p))}
                className="-my-1 -mr-1 flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-background/60 hover:text-foreground"
                onClick={(e) => {
                  e.stopPropagation()
                  drill(r.p)
                }}
              >
                <ChevronRight className="size-4" />
              </button>
            )}
          </div>
        ))}
        {shown && rows.length === 1 && (
          <div role="status" className="px-2 py-2 text-sm text-muted-foreground">
            {headings.isError
              ? t.pageLinks.headingsError
              : headings.isFetching
                ? t.pageLinks.pickerLoading
                : headingFilter.trim()
                  ? t.pageLinks.headingsNoMatch
                  : t.pageLinks.headingsEmpty}
          </div>
        )}
        {!shown && items.length === 0 && (
          <div role="status" className="px-2 py-2 text-sm text-muted-foreground">
            {found.isError
              ? t.pageLinks.pickerError
              : found.isFetching
                ? t.pageLinks.pickerLoading
                : t.pageLinks.pickerEmpty}
          </div>
        )}
      </div>
      <div className="border-t px-2 py-1 text-xs text-muted-foreground pointer-coarse:hidden">
        {shown ? t.pageLinks.headingsHint : t.pageLinks.pickerHint}
      </div>
    </div>,
    document.body,
  )
}
