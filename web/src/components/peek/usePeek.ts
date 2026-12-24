import { useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { useUrls } from '@/api/hooks'
import { useIsMobile } from '@/hooks/use-mobile'
import { useStepInPage } from '@/lib/layers'
import { prefsStore } from '@/lib/prefsStore'

// A side peek: a page open beside the listing it was picked from, named in the listing's address as `?peek=<id>`, so
// a reload finds it again and the browser's back closes it.

// What a plain click on a page in a list does: open the page (as always), or a side peek. The person's own choice.
export type PeekClick = 'page' | 'peek'
export const PEEK_CLICK_KEY = 'pb.peek.click'
export const getPeekClick = (): PeekClick => (prefsStore().read(PEEK_CLICK_KEY) === 'peek' ? 'peek' : 'page')
export const setPeekClick = (v: PeekClick): void => prefsStore().write(PEEK_CLICK_KEY, v)

// The width of the panel where it stands beside the listing, remembered per person. It is clamped whenever it is read,
// so a width kept on a wide screen still leaves the listing room on a narrower one.
export const PEEK_WIDTH_KEY = 'pb.peek.width'
export const PEEK_MIN_WIDTH = 400
export const PEEK_MAX_WIDTH = 900
const PEEK_DEFAULT_WIDTH = 560
// What the listing keeps beside a docked panel.
export const LISTING_MIN_WIDTH = 360
export const PEEK_STEP = 32

export function clampPeekWidth(width: number, main: number): number {
  const max = Math.max(PEEK_MIN_WIDTH, Math.min(PEEK_MAX_WIDTH, main - LISTING_MIN_WIDTH))
  return Math.round(Math.min(max, Math.max(PEEK_MIN_WIDTH, width)))
}
export function getPeekWidth(): number {
  const v = prefsStore().read(PEEK_WIDTH_KEY)
  return typeof v === 'number' && Number.isFinite(v) ? v : PEEK_DEFAULT_WIDTH
}
export const setPeekWidth = (px: number): void => prefsStore().write(PEEK_WIDTH_KEY, Math.round(px))

// What the history entry of a peek that this tab opened carries: closing it goes back, so back and Close agree.
interface PeekState {
  peekPushed?: boolean
}

// The entry of a peek whose page was opened in full from it, beside the list. In a window made narrow since, that entry
// would show the same page over the list: Back passes it.
let expanded: { key: string; id: string } | null = null

export interface Peek {
  // The page in the peek, or null. In a narrow window it covers the listing (PeekPanel): a window made narrow, or
  // loaded again, goes on with the page that was beside the list.
  current: string | null
  // Whether a page can be opened in a peek here. Not in a narrow window: there it opens as the full page.
  available: boolean
  open: (id: string) => void
  // Another page in the same peek (previous/next, a link in it): the address is replaced.
  go: (id: string) => void
  // The full page of another page, after this one.
  visit: (id: string) => void
  close: () => void
  expand: (opts?: { openHistory?: boolean }) => void | Promise<void>
}

export function usePeek(): Peek {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const urls = useUrls()
  const phone = useIsMobile()
  const current = params.get('peek') || null
  const state = (location.state ?? null) as PeekState | null
  // Back from it closes it, and leaves the page in it.
  useStepInPage(current !== null && !!state?.peekPushed, false)
  // The address as it is when a change is made, not as it was when the change was asked for: a page put back from
  // its draft opens in the peek after a request, and a sort chosen meanwhile must stay.
  const latest = useRef(location)
  useLayoutEffect(() => {
    latest.current = location
  })
  const withPeek = (id: string | null) => () => {
    const next = new URLSearchParams(latest.current.search)
    if (id === null) next.delete('peek')
    else next.set('peek', id)
    return next
  }
  const go = (id: string) =>
    setParams(withPeek(id), { replace: true, state: (latest.current.state ?? null) as PeekState | null })
  const close = () => {
    if (state?.peekPushed) void navigate(-1)
    else setParams(withPeek(null), { replace: true })
  }
  const { key } = location
  useLayoutEffect(() => {
    const from = expanded
    if (from?.key !== key) return
    expanded = null
    if (phone && from.id === current) close()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the entry is come to
  }, [key])
  return {
    current,
    available: !phone,
    // Opening pushes an entry, so back closes the peek; with one already open the page in it is replaced.
    open: (id) => (current ? go(id) : setParams(withPeek(id), { state: { peekPushed: true } satisfies PeekState })),
    go,
    visit: (id) => void navigate(urls.page(id)),
    close,
    expand: async (opts) => {
      if (!current) return
      const to = urls.page(current)
      if (!phone) expanded = { key, id: current }
      // Over the listing the full page looks the same: one Back from it leads to the list. It takes the entry of the
      // peek, or, with no entry of the list below (the address was opened so), the list takes it first.
      else if (!state?.peekPushed)
        await navigate({ search: withPeek(null)().toString(), hash: latest.current.hash }, { replace: true })
      void navigate(to, { replace: phone && !!state?.peekPushed, state: opts ?? null })
    },
  }
}
