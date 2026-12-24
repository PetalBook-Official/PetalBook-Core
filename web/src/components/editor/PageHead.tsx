import { useState } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { keys, useSpacePermissions } from '@/api/hooks'
import { PageIcon } from '@/components/icons/PageIcon'
import { useStays } from '@/components/ui/motion'
import { fileUrl } from '@/api/client'
import { usePageStyle } from '@/lib/icons/useStyles'

// What is known of a page before it has been read: a list, the tree or the search it was opened from says how it begins.
// It stands in the page's placeholder (EditorSkeleton) where the page will have it, and stays as the text comes in.

export interface KnownPage {
  folder: string
  title?: string
  subtitle?: string
  icon?: string
  color?: string
  cover?: string
  effectiveType?: string
}

/** The page as far as what has been read tells it: nothing is asked for it. */
export function knownPage(qc: QueryClient, space: string, id: string): KnownPage | undefined {
  let best: KnownPage | undefined
  const look = (v: unknown): void => {
    if (!v || typeof v !== 'object' || best?.title) return
    const o = v as { id?: unknown; folder?: unknown; title?: unknown }
    if (o.id === id && typeof o.folder === 'string') {
      // (One that says no more than the folder is better than none.)
      if (!best || typeof o.title === 'string') best = v as KnownPage
      return
    }
    for (const child of Object.values(v)) look(child)
  }
  for (const queryKey of [keys.space(space), ['search']])
    for (const [, data] of qc.getQueriesData({ queryKey })) look(data)
  return best
}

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

/** What the head of a page is told by, from the placeholder to the page: the same is not brought in again. */
export const headKey = (title: string, icon?: string) => `${icon ?? ''}|${title}`
export const coverKey = (src: string) => `cover|${src}`

/** The head of a page that is on its way: undefined where nothing of it is known. */
export function useKnownHead(space: string, id: string) {
  const known = useKnownPage(space, id)
  const { write } = useSpacePermissions()
  const style = usePageStyle(!!known?.effectiveType && !known.icon)(known ?? {})
  if (!known?.title) return undefined
  return {
    cover: known.cover ? <KnownCover src={fileUrl(space, known.cover)} /> : undefined,
    // The row above the title, for what the page has not got yet.
    row: write && (!style.icon || !known.cover),
    name: known.title,
    title: <KnownTitle title={known.title} icon={style.icon} color={style.color} />,
    subtitle: known.subtitle,
  }
}

function KnownTitle({ title, icon, color }: { title: string; icon?: string; color?: string }) {
  return (
    <div className="flex items-start gap-2" {...useStays(headKey(title, icon))}>
      {icon && (
        <div className="flex size-11 shrink-0 items-center justify-center">
          <PageIcon icon={icon} color={color} className="size-8" emojiSize="1.75rem" />
        </div>
      )}
      <div className="pb-title min-w-0 flex-1 break-words whitespace-pre-wrap">{title}</div>
    </div>
  )
}

function KnownCover({ src }: { src: string }) {
  return (
    <div
      className="h-40 w-full shrink-0 overflow-hidden border-b bg-muted @2xl/main:h-52 @5xl/main:h-60"
      {...useStays(coverKey(src))}
    >
      <img src={src} alt="" decoding="async" draggable={false} className="size-full object-cover object-center" />
    </div>
  )
}
