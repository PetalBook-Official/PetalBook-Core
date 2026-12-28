// The entries of a listing as cards, and what they share with the rows (EntryRows): they carry `data-file-key` (the context
// menu finds the entry by it), can be selected with a checkbox, dragged, and (folders) dropped onto.

import { useLayoutEffect, useRef, useState, type DragEvent, type MouseEvent } from 'react'
import { Link } from 'react-router'
import { Folder as FolderIcon } from 'lucide-react'
import { PageIcon } from '@/components/icons/PageIcon'
import { useFolderStyle } from '@/lib/icons/useStyles'
import { fileUrl } from '@/api/client'
import { useSpaceId, useSpacePermissions } from '@/api/hooks'
import type { PageSummary } from '@/api/types'
import { TagChip } from '@/components/TagChip'
import { cardTitleLine } from '@/lib/listView'
import { itemKey, type FileItem, type FolderEntry } from '@/lib/folders'
import { absoluteTime, relativeTime } from '@/lib/time'
import type { SpaceUrls } from '@/lib/urls'
import { t } from '@/i18n'
import { endDrag, startDrag } from './dnd'
import { ENTRY_ATTR, MoreButton } from './FileContextMenu'
import { OpenBesideButton, peekClick, useEntryPeek, type EntryPeek } from '@/components/peek/PeekProvider'
import { RowCheck } from './BulkSelection'
import { useFileOps } from './FileOps'
import { useDropTarget } from './useDropTarget'
import { ExcerptText } from './ExcerptText'
import { DraftMark } from './DraftMark'
import { PinMark } from './PinMark'
import { PublicMark } from './PublicMark'
import { UnsentMark } from './UnsentMark'

export interface Picked {
  shift: boolean
}

// What an entry needs to know about the selection around it.
export interface EntryState {
  selected: boolean
  // Whether anything at all is selected: checkboxes then stay visible.
  selecting: boolean
  pick: (mods: Picked) => void
  // What dragging this entry takes along: the selection if it is in it.
  dragItems: () => FileItem[]
}

// Shift, ⌘ and Ctrl change what a click on an entry means; a plain click opens it.
// The one rule of a click on an entry, in every list, wide rows and narrow alike: with `write`, a ctrl/⌘-click picks it
// into the selection and a shift-click picks a range; a middle click (the browser's own, on the link) or the menu's
// "Open in new tab" opens it in a new tab. Without `write` there is no selection. A plain left click is the
// browser's (the page opens), or, for a page in a listing whose reader chose so, opens it in the side peek (`peek`).
export function useEntryClick(state: EntryState, pageId?: string) {
  const { erase } = useSpacePermissions()
  const peek = useEntryPeek(pageId)
  // Selecting is for moving and deleting: `erase` is enough (a space read only over a quota still deletes).
  return (e: MouseEvent) => entryClick(erase, e, state.pick, peek)
}

/** The rule itself, for a list that reads `write` once for all its rows. */
export function entryClick(write: boolean, e: MouseEvent, pick: (mods: Picked) => void, peek?: EntryPeek) {
  // Selecting is for moving and deleting: without `write` the click just opens.
  if (write && (e.shiftKey || e.metaKey || e.ctrlKey)) {
    e.preventDefault()
    pick({ shift: e.shiftKey && !e.metaKey && !e.ctrlKey })
    return
  }
  peekClick(e, peek)
}

// The buttons at the corner of a page's card: "Open beside" (where there is a peek) and "…" (with the menu). On a
// touch screen they stand apart, so the larger area each has to hit does not cover the other.
function EndButtons({ id, label, className }: { id: string; label: string; className: string }) {
  return (
    <div className={`absolute flex items-center gap-1 pointer-coarse:gap-4 ${className}`}>
      <OpenBesideButton id={id} label={label} />
      <MoreButton label={label} />
    </div>
  )
}
export function useDragSource(state: EntryState) {
  return useDragSourceAs(useSpacePermissions().write, state.dragItems)
}

/** The same, with `write` given by the caller (a list that reads it once); `dragItems` is called when a drag starts. */
export function useDragSourceAs(write: boolean, dragItems: () => FileItem[]) {
  const [dragging, setDragging] = useState(false)
  return {
    dragging,
    props: {
      draggable: write,
      onDragStart: (e: DragEvent) => {
        startDrag(e, dragItems())
        setDragging(true)
      },
      onDragEnd: () => {
        endDrag()
        setDragging(false)
      },
    },
  }
}

// The text of a card is cut at this many lines; the cut is shown as a fade.
const CARD_LINES = 12

const cardClass = (selected: boolean, dragging: boolean) =>
  `group/entry relative rounded-xl border bg-card text-card-foreground transition-colors ${selected ? 'border-primary ring-2 ring-primary/50' : 'hover:bg-muted/50'} ${dragging ? 'opacity-50' : ''}`

// A card's checkbox sits in its corner and shows on hover, on focus, or while selecting.
function CardCheck({ state, label }: { state: EntryState; label: string }) {
  const { erase } = useSpacePermissions()
  const show = state.selected || state.selecting
  if (!erase) return null
  return (
    <RowCheck
      checked={state.selected}
      label={t.manage.selectItem(label)}
      onPick={state.pick}
      className={`absolute top-0 left-0 z-10 opacity-0 transition-opacity duration-fast group-focus-within/entry:opacity-100 group-hover/entry:opacity-100 ${show ? 'opacity-100' : ''} motion-reduce:transition-none pointer-coarse:-top-1 [&>input:not(:checked)]:bg-card`}
    />
  )
}

// A card's cover: the box keeps its height before the picture arrives (no column of cards moves), and keeps it, empty,
// when the picture cannot be shown. Fetched only when the card comes near the view. The picture is decoration.
// The summary has a cover only for a file of the space: a picture from elsewhere never reaches a card.
function CardCover({ path }: { path: string }) {
  const space = useSpaceId()
  const [failed, setFailed] = useState<string | null>(null)
  return (
    <div data-slot="card-cover" className="aspect-[2/1] w-full overflow-hidden rounded-t-xl bg-muted">
      {failed !== path && (
        <img
          key={path}
          src={fileUrl(space, path)}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFailed(path)}
          className="size-full object-cover"
        />
      )}
    </div>
  )
}

// For short copy: the text itself, a muted line of where it is from, its tags
// and when it was changed. The whole card opens the page.
export function PageCard({
  page,
  urls,
  state,
  marked = true,
}: {
  page: PageSummary
  urls: SpaceUrls
  state: EntryState
  marked?: boolean
}) {
  const space = useSpaceId()
  const titleLine = cardTitleLine(page)
  const text = useRef<HTMLDivElement>(null)
  const [clipped, setClipped] = useState(false)
  const onClick = useEntryClick(state, page.id)
  const drag = useDragSource(state)

  // Whether the text runs past the cut depends on the width of the column.
  useLayoutEffect(() => {
    const el = text.current
    if (!el) return
    const measure = () => setClipped(el.scrollHeight > el.clientHeight + 1)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [page.excerpt])

  const empty = !page.excerpt && !titleLine
  return (
    <li
      {...{ [ENTRY_ATTR]: `p:${page.id}` }}
      className={`mb-3 break-inside-avoid ${cardClass(state.selected, drag.dragging)}`}
    >
      <CardCheck state={state} label={page.label || t.list.blankPage} />
      <Link
        to={urls.page(page.id)}
        onClick={onClick}
        className="block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        {...drag.props}
      >
        {page.cover && <CardCover path={page.cover} />}
        <div className="p-3.5">
          {titleLine && (
            <div className="mb-1.5 pr-7 text-[0.95rem] leading-snug font-medium break-words">{titleLine}</div>
          )}
          {page.excerpt ? (
            <div
              ref={text}
              className="overflow-hidden text-[0.9rem] leading-relaxed break-words whitespace-pre-line"
              style={{
                maxHeight: `${CARD_LINES * 1.625}em`,
                ...(clipped
                  ? {
                      maskImage: 'linear-gradient(to bottom, #000 75%, transparent)',
                      WebkitMaskImage: 'linear-gradient(to bottom, #000 75%, transparent)',
                    }
                  : {}),
              }}
            >
              <ExcerptText text={page.excerpt} />
            </div>
          ) : (
            empty && <div className="text-sm text-muted-foreground">{t.list.untitledHint}</div>
          )}
          <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            <DraftMark page={page} />
            {marked && page.pinned && <PinMark />}
            {page.public && <PublicMark />}
            <UnsentMark space={space} page={page.id} />
            {page.source.length > 0 && <span className="break-all">——{t.fmt.list(page.source)}</span>}
            {page.tags?.map((tag) => (
              <TagChip key={tag} tag={tag} />
            ))}
            <time dateTime={page.updated} title={absoluteTime(page.updated)} className="ml-auto tabular-nums">
              {relativeTime(page.updated)}
            </time>
          </div>
        </div>
      </Link>
      <EndButtons
        id={page.id}
        label={page.label || t.list.blankPage}
        className="top-1.5 right-1.5 [&>button]:bg-card/80"
      />
    </li>
  )
}

export function FolderCard({ folder, urls, state }: { folder: FolderEntry; urls: SpaceUrls; state: EntryState }) {
  const ops = useFileOps()
  const onClick = useEntryClick(state)
  const drag = useDragSource(state)
  const drop = useDropTarget(folder.path, ops?.index, (items, target) => void ops?.moveTo(items, target))
  const style = useFolderStyle()(folder.path)
  return (
    <li
      {...{ [ENTRY_ATTR]: `f:${folder.path}` }}
      className={`${cardClass(state.selected, drag.dragging)} ${drop.over ? 'border-primary bg-primary/15 ring-2 ring-primary/40' : ''}`}
      {...drop.props}
    >
      <CardCheck state={state} label={folder.name} />
      <Link
        to={urls.folder(folder.path)}
        onClick={onClick}
        className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 pr-9 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        {...drag.props}
      >
        <PageIcon
          icon={style.icon}
          color={style.color}
          fallback={<FolderIcon className="size-5 shrink-0 fill-current/15 text-muted-foreground" />}
          className="size-5"
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.95rem] font-medium">{folder.name}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {t.manage.folderPages(folder.total)}
            {folder.updated && (
              <>
                {' · '}
                <time dateTime={folder.updated} title={absoluteTime(folder.updated)}>
                  {relativeTime(folder.updated)}
                </time>
              </>
            )}
          </span>
        </span>
      </Link>
      <MoreButton label={folder.name} className="absolute top-2.5 right-1.5 bg-card/80" />
    </li>
  )
}

// Entries as items, for the selection and the menu.
export const pageItem = (p: PageSummary): FileItem => ({
  kind: 'page',
  id: p.id,
  folder: p.folder,
  label: p.label,
  ...(p.pinned ? { pinned: true } : {}),
})
export const folderItem = (f: FolderEntry): FileItem => ({ kind: 'folder', path: f.path })
export const entryKey = itemKey
