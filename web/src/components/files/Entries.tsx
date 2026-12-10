// The entries of a listing: pages and folders, as rows and as cards. They all
// carry `data-file-key` (the context menu finds the entry by it), can be
// selected with a checkbox, dragged, and (folders) dropped onto.

import { useLayoutEffect, useRef, useState, type DragEvent, type MouseEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Check, FileText, Folder as FolderIcon } from 'lucide-react'
import { PageIcon } from '@/components/icons/PageIcon'
import { useFolderStyle, usePageStyle } from '@/lib/icons/useStyles'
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
import { ENTRY_ATTR, MoreButton, useHasEntryMenu } from './FileContextMenu'
import {
  OpenBesideButton,
  peekClick,
  useEntryPeek,
  useOpenBeside,
  type EntryPeek,
} from '@/components/peek/PeekProvider'
import { useFileOps } from './FileOps'
import { useDropTarget } from './useDropTarget'
import { ExcerptText } from './ExcerptText'
import { PinMark } from './PinMark'
import { PublicMark } from './PublicMark'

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

// The buttons at the end of a page's row or card: "Open beside" (where there is a peek) and "…" (with the menu). On a
// touch screen they stand apart, so the larger area each has to hit does not cover the other.
function EndButtons({ id, label, className }: { id: string; label: string; className: string }) {
  return (
    <div className={`absolute flex items-center gap-1 pointer-coarse:gap-4 ${className}`}>
      <OpenBesideButton id={id} label={label} />
      <MoreButton label={label} />
    </div>
  )
}
// The room the row's text leaves for those buttons: one, or both.
function useEndRoom(): string {
  const beside = useOpenBeside() !== null
  const menu = useHasEntryMenu()
  const both = beside && menu
  return both ? 'pr-[4.25rem] pointer-coarse:pr-[5.5rem]' : 'pr-10'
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

function Checkbox({
  checked,
  label,
  onPick,
  className,
}: {
  checked: boolean
  label: string
  onPick: (m: Picked) => void
  className: string
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onPick({ shift: e.shiftKey })
      }}
      className={`flex size-5 items-center justify-center rounded border outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${checked ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background'} ${className}`}
    >
      {checked && <Check className="size-3.5" strokeWidth={3} />}
    </button>
  )
}

// A row's first column: the kind icon, swapped for the checkbox while the row
// is hovered or focused, or whenever something is selected.
function Leading({ icon, state, label }: { icon: ReactNode; state: EntryState; label: string }) {
  const { erase } = useSpacePermissions()
  const show = state.selected || state.selecting
  if (!erase)
    return (
      <div className="absolute top-2.5 left-3 size-6">
        <span className="flex size-6 items-center justify-center text-muted-foreground">{icon}</span>
      </div>
    )
  return (
    <div className="absolute top-2.5 left-3 size-6">
      <span
        className={`flex size-6 items-center justify-center text-muted-foreground group-focus-within/entry:invisible group-hover/entry:invisible ${show ? 'invisible' : ''}`}
      >
        {icon}
      </span>
      <Checkbox
        checked={state.selected}
        label={t.manage.selectItem(label)}
        onPick={state.pick}
        className={`absolute inset-0 m-auto opacity-0 group-focus-within/entry:opacity-100 group-hover/entry:opacity-100 focus-visible:opacity-100 ${show ? 'opacity-100' : ''}`}
      />
    </div>
  )
}

const rowClass = (selected: boolean, over: boolean, dragging: boolean) =>
  `group/entry relative rounded-lg transition-colors ${over ? 'bg-primary/15 ring-2 ring-primary/40' : selected ? 'bg-primary/10' : 'hover:bg-muted/70'} ${dragging ? 'opacity-50' : ''}`

const linkClass =
  'flex items-start gap-3 rounded-lg py-2.5 pl-11 outline-none focus-visible:ring-2 focus-visible:ring-ring/50'

export function PageRow({
  page,
  showFolder,
  index,
  urls,
  state,
  marked = true,
}: {
  page: PageSummary
  showFolder: boolean
  index: number
  urls: SpaceUrls
  state: EntryState
  // Whether a pinned page shows its pin (the pinned section says it once, for all of them).
  marked?: boolean
}) {
  const onClick = useEntryClick(state, page.id)
  const drag = useDragSource(state)
  const name = page.label || t.list.blankPage
  const style = usePageStyle()(page)
  const room = useEndRoom()
  return (
    <li {...{ [ENTRY_ATTR]: `p:${page.id}` }} className={rowClass(state.selected, false, drag.dragging)}>
      <Leading
        icon={
          <PageIcon
            icon={style.icon}
            color={style.color}
            fallback={<FileText className="size-[18px]" />}
            className="size-[18px]"
          />
        }
        state={state}
        label={name}
      />
      <Link
        to={urls.page(page.id)}
        data-index={index}
        onClick={onClick}
        className={`${linkClass} ${room}`}
        {...drag.props}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            {/* An untitled page shows its first line, in a lighter colour. */}
            <span className={`truncate text-[0.95rem] ${page.untitled ? 'text-muted-foreground' : 'font-medium'}`}>
              {name}
            </span>
            {marked && page.pinned && <PinMark className="self-center" />}
            {page.public && <PublicMark className="self-center" />}
            {page.subtitle && (
              <span className="hidden truncate text-sm text-muted-foreground @xl:inline">{page.subtitle}</span>
            )}
          </div>
          {page.subtitle && <div className="truncate text-sm text-muted-foreground @xl:hidden">{page.subtitle}</div>}
          {(page.tags?.length || showFolder) && (
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              {showFolder && page.folder && (
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <FolderIcon className="size-3" />
                  {page.folder}
                </span>
              )}
              {page.tags?.map((tag) => (
                <TagChip key={tag} tag={tag} />
              ))}
            </div>
          )}
        </div>
        <time
          dateTime={page.updated}
          title={absoluteTime(page.updated)}
          className="shrink-0 pt-0.5 text-xs whitespace-nowrap text-muted-foreground tabular-nums"
        >
          {relativeTime(page.updated)}
        </time>
      </Link>
      <EndButtons id={page.id} label={name} className="top-2 right-2" />
    </li>
  )
}

export function FolderRow({ folder, urls, state }: { folder: FolderEntry; urls: SpaceUrls; state: EntryState }) {
  const ops = useFileOps()
  const onClick = useEntryClick(state)
  const drag = useDragSource(state)
  const drop = useDropTarget(folder.path, ops?.index, (items, target) => void ops?.moveTo(items, target))
  const style = useFolderStyle()(folder.path)
  return (
    <li
      {...{ [ENTRY_ATTR]: `f:${folder.path}` }}
      className={rowClass(state.selected, drop.over, drag.dragging)}
      {...drop.props}
    >
      <Leading
        icon={
          <PageIcon
            icon={style.icon}
            color={style.color}
            fallback={<FolderIcon className="size-[18px] fill-current/15" />}
            className="size-[18px]"
          />
        }
        state={state}
        label={folder.name}
      />
      <Link
        to={urls.folder(folder.path)}
        onClick={onClick}
        className={`${linkClass} items-center py-3 pr-10`}
        {...drag.props}
      >
        <span className="min-w-0 flex-1 truncate text-[0.95rem] font-medium">{folder.name}</span>
        <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
          {t.manage.folderPages(folder.total)}
        </span>
      </Link>
      <MoreButton label={folder.name} className="absolute top-2.5 right-2" />
    </li>
  )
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
    <Checkbox
      checked={state.selected}
      label={t.manage.selectItem(label)}
      onPick={state.pick}
      className={`absolute top-2 left-2 z-10 opacity-0 shadow-sm group-focus-within/entry:opacity-100 group-hover/entry:opacity-100 focus-visible:opacity-100 ${show ? 'opacity-100' : ''}`}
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
            {marked && page.pinned && <PinMark />}
            {page.public && <PublicMark />}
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
