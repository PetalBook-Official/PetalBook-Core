import { useMemo, useState, type ReactNode } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { ImagePlus, SmilePlus } from 'lucide-react'
import { fileUrl } from '@/api/client'
import { keys, lastMade, useActiveSpace, useSession, useSpacePermissions, useTypes } from '@/api/hooks'
import type { Page } from '@/api/types'
import { useFileOps } from '@/components/files/FileOps'
import { HeadIcon } from '@/components/icons/PageHeaderIcon'
import type { KnownHead } from '@/components/skeletons'
import { useStays } from '@/components/ui/motion'
import { draftRefFor, loadDraft } from '@/editor/draftStore'
import { fieldsOf } from '@/editor/saveController'
import { t } from '@/i18n'
import { onButton } from '@/i18n/menuWords'
import { addressToUrl } from '@/lib/fileAddress'
import { usePageStyle } from '@/lib/icons/useStyles'
import { coverOf } from './coverOf'
import { CoverBanner } from './CoverBanner'

// What is known of a page before it has been read: a list, the tree or the search it was opened from says how it begins.
// It stands in the page's placeholder (EditorSkeleton) where the page will have it, and stays as the text comes in.

const words = (v: unknown) => (typeof v === 'string' ? v : undefined)

export interface KnownPage {
  folder: string
  path?: string
  title?: string
  untitled?: boolean
  // What the lists call it: without a title, the first line of its text.
  label?: string
  subtitle?: string
  icon?: string
  color?: string
  cover?: string
  effectiveType?: string
}

/** Pages as far as what has been read tells them: nothing is asked for them, and what has been read is gone through once. */
export function knownPages(qc: QueryClient, space: string, ids: Iterable<string>): Map<string, KnownPage> {
  const best = new Map<string, KnownPage>()
  // Those of which no title was found yet.
  const open = new Set(ids)
  const all = [...open]
  const look = (v: unknown): void => {
    if (!v || typeof v !== 'object' || open.size === 0) return
    const o = v as { id?: unknown; folder?: unknown; title?: unknown }
    if (typeof o.id === 'string' && open.has(o.id) && typeof o.folder === 'string') {
      // (One that says no more than the folder is better than none.)
      if (!best.has(o.id) || typeof o.title === 'string' || (v as KnownPage).untitled) best.set(o.id, v as KnownPage)
      if (best.get(o.id)!.title) open.delete(o.id)
      return
    }
    for (const child of Object.values(v)) look(child)
  }
  for (const queryKey of [keys.space(space), ['search']])
    // (A page that was read before is no listing: it says nothing of a title, and is out of date before one is.)
    for (const [key, data] of open.size ? qc.getQueriesData({ queryKey }) : []) if (key[2] !== 'seen') look(data)
  for (const id of all) {
    const page = best.get(id)
    if (page?.title) continue
    // One that has just been made is in no list yet.
    const made = lastMade(space, id)
    if (made)
      best.set(id, {
        folder: made.folder,
        title: words(made.meta.title) ?? '',
        icon: words(made.meta.icon),
        color: words(made.meta.color),
        effectiveType: made.effectiveType,
      })
    // (A listing says of a page without a title that it has none.)
    else if (page?.untitled) best.set(id, { ...page, title: '' })
  }
  return best
}
export const knownPage = (qc: QueryClient, space: string, id: string): KnownPage | undefined =>
  knownPages(qc, space, [id]).get(id)

export const useKnownPage = (space: string, id: string) => {
  const qc = useQueryClient()
  const at = `${space}/${id}`
  const read = () => ({ at, page: knownPage(qc, space, id) })
  const [known, setKnown] = useState(read)
  if (known.at === at) return known.page
  const next = read()
  setKnown(next)
  return next.page
}

/** What can be told of a page that has no editor yet, from a listing or from the page itself. */
export interface KnownDocument {
  title: string
  subtitle?: string
  // Its own icon, not its type's.
  icon?: string
  color?: string
  effectiveType?: string
  // The address of its cover, '' for none.
  cover: string
  // Whether it may only be read; undefined where only the page itself says so.
  readOnly?: boolean
  // It is the page that lets its text be edited, not the space: what stands above the text is as for a reader.
  byPage?: boolean
  // How its text is saved: undefined where the editor finds out (this device has text that the server may not have).
  // 'kept': the server has all of it; whether as a draft is not known before the page has been read.
  saved?: 'kept' | 'saved' | 'drafted' | 'conflict'
}

/** `page`: as it has been read, once it has. */
export function useKnownDocument(space: string, id: string, page: Page | null = null): KnownDocument | undefined {
  const listed = useKnownPage(space, id)
  const userId = useSession().data?.user?.id ?? 'local'
  const { write, erase, quota } = useSpacePermissions()
  const { resolving } = useActiveSpace()
  const local = useMemo(() => loadDraft(draftRefFor(userId, space, id)), [userId, space, id])
  if (resolving || (!page && listed?.title === undefined)) return undefined
  // Over a quota a page is read only, but for one with a draft (EditorSession).
  const drafted = page ? !!page.draft : undefined
  // (Told by the page alone. Until it has been read it is taken for one that may only be read, as nearly all are.)
  const byPage = !write && !!page?.pageAccess
  const typing = write || byPage || (erase && quota !== null && (drafted || !!local))
  const readOnly = typing ? false : erase && quota !== null && !page ? undefined : true
  const unsent = typing && !!local && local.confirmed === undefined
  if (!page)
    return {
      ...listed,
      title: listed!.title!,
      cover: listed!.cover ? fileUrl(space, listed!.cover) : '',
      readOnly,
      saved: unsent ? undefined : 'kept',
    }
  const fields = unsent
    ? local.fields
    : typing && page.draft
      ? fieldsOf(page.draft.meta, page.meta)
      : fieldsOf(page.meta)
  const cover = coverOf(fields.others ?? page.meta)
  return {
    title: fields.title,
    subtitle: fields.subtitle,
    icon: words(page.meta.icon),
    color: words(page.meta.color),
    effectiveType: page.effectiveType,
    cover: cover && addressToUrl(space, page.folder, cover),
    readOnly,
    byPage,
    saved: unsent ? undefined : !page.draft ? 'saved' : page.draft.stale ? 'conflict' : 'drafted',
  }
}

/** What the head of a page is told by, from the placeholder to the page: the same is not brought in again. */
export const headKey = (title: string, icon?: string) => `${icon ?? ''}|${title}`
export const coverKey = (src: string) => `cover|${src}`

/** The head of a page that is on its way: undefined where nothing of it is known. A press on a button of it is handed
 *  to `onPress`, as a selector of the editor's (StillTap). */
export function useKnownHead(
  id: string,
  known: KnownDocument | undefined,
  onPress: (button: string) => void = () => {},
  // Nothing of it can be pressed: only the room of the buttons is there.
  fixed = false,
): KnownHead | undefined {
  const { write } = useSpacePermissions()
  const ops = useFileOps()
  // A page without an icon has its type's.
  const typed = !!known?.effectiveType && !known.icon
  const types = useTypes(typed)
  const style = usePageStyle(typed)(known ?? {})
  if (!known) return undefined
  const press = (slot: string) => () => onPress(`[data-slot="${slot}"]`)
  const writes = known.readOnly === false && !known.byPage
  const icons = write && !!ops && !fixed
  // Whether the row above the title has a button, once there is an editor.
  const row = (write && !!ops && !style.icon) || (writes && !known.cover)
  return {
    cover: known.cover ? (
      <KnownCover src={known.cover}>
        <CoverBanner
          src={known.cover}
          peek={false}
          write={writes && !fixed}
          onChange={press('cover-change')}
          onRemove={press('cover-remove')}
        />
      </KnownCover>
    ) : undefined,
    writes,
    row: (
      <TitleRow
        id={id}
        onIcon={icons && !style.icon && (!typed || types.isSuccess) ? press('add-icon') : undefined}
        onCover={writes && !known.cover && !fixed ? press('add-cover') : undefined}
        // Whether the type has an icon is not known yet.
        room={(write && typed && !types.isSuccess) || (fixed && row)}
      />
    ),
    title: (
      <KnownTitle
        title={known.title}
        icon={style.icon}
        color={style.color}
        onIcon={icons ? press('page-icon') : undefined}
      />
    ),
    subtitle: known.subtitle,
  }
}

const QUIET =
  'mb-1 inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground opacity-0 transition-opacity outline-none hover:bg-muted hover:text-foreground touch-hit focus-visible:opacity-100 pointer-coarse:opacity-70 pointer-fine:[.group\\/title:hover_&]:opacity-100'

/** The row above the title: a quiet button for each thing the page has not got yet, which appears when the pointer is
 *  near (always on a touch screen). */
export function TitleRow({
  id,
  onIcon,
  onCover,
  room = false,
}: {
  id: string
  onIcon?: () => void
  onCover?: () => void
  // The row is there though nothing is in it.
  room?: boolean
}) {
  return (
    <div
      className={`flex flex-wrap items-end gap-1 ${room ? 'min-h-9' : ''}`}
      {...useStays(`row|${id}|${onIcon ? 'icon' : ''}|${onCover ? 'cover' : ''}`)}
    >
      {onIcon && (
        <button type="button" data-slot="add-icon" onClick={onIcon} className={QUIET}>
          <SmilePlus className="size-4" aria-hidden />
          {onButton(t.icons.menu)}
        </button>
      )}
      {onCover && (
        <button type="button" data-slot="add-cover" onClick={onCover} className={QUIET}>
          <ImagePlus className="size-4" aria-hidden />
          {onButton(t.cover.add)}
        </button>
      )}
    </div>
  )
}

function KnownTitle({
  title,
  icon,
  color,
  onIcon,
}: {
  title: string
  icon?: string
  color?: string
  onIcon?: () => void
}) {
  return (
    <div className="flex items-start gap-2" {...useStays(headKey(title, icon))}>
      {icon && <HeadIcon icon={icon} color={color} onClick={onIcon} />}
      <div className="pb-title min-w-0 flex-1 break-words whitespace-pre-wrap">
        {title || <span className="text-muted-foreground opacity-50 print:hidden">{t.editor.titlePlaceholder}</span>}
      </div>
    </div>
  )
}

function KnownCover({ src, children }: { src: string; children: ReactNode }) {
  return <div {...useStays(coverKey(src))}>{children}</div>
}
