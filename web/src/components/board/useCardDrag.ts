// A card of the board that is picked up (lib/pickUp): a copy of it follows the pointer over the board, and the card itself,
// dimmed, stands where it would go. In a view sorted by hand the cards of the column it is over make way; else the column
// as a whole takes it. Let go where nothing takes it, it goes back.
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { PageSummary } from '@/api/types'
import { carried } from '@/components/ui/carried'
import { glide } from '@/components/ui/sortable'
import { EASE, motionOk, MS } from '@/lib/motion'
import { pickable, scrollers, scrollNear, type Held } from '@/lib/pickUp'
import { SortLine } from '@/lib/sortLine'

const COLUMN = '[data-column]'
const cardsOf = (column: Element) => [...column.querySelectorAll<HTMLElement>('[data-card]')]
const listOf = (column: Element) => column.querySelector<HTMLElement>('[data-slot="column-cards"]')

export interface BoardDrop {
  // Whether a card of the column `from` can be let go on the column `to`.
  takes: (row: PageSummary, from: string, to: string) => boolean
  // Whether the cards have an order of their own.
  ordered: boolean
  // `before`: the card it goes before, null for the end; undefined where there is no order.
  onDrop: (row: PageSummary, from: string, to: string, before: string | null | undefined) => void
}
export interface BoardDrag {
  // The column a card is over that would take it, and whether one is held.
  over: string | null
  held: boolean
  lift: (el: HTMLElement, row: PageSummary, x: number, y: number) => Held | null
}

export function useBoardDrag(options: BoardDrop): BoardDrag {
  const [over, setOver] = useState<string | null>(null)
  const [held, setHeld] = useState(false)
  const live = useRef(options)
  useLayoutEffect(() => {
    live.current = options
  })
  const lift = useCallback((el: HTMLElement, row: PageSummary, x0: number, y0: number): Held | null => {
    const home = el.closest(COLUMN)
    const homeList = home && listOf(home)
    if (!home || !homeList) return null
    const from = home.getAttribute('data-column')!
    const size = el.getBoundingClientRect()
    const lines = new Map<Element, SortLine>()
    const lineOf = (column: Element): SortLine | null => {
      if (!live.current.ordered) return null
      let line = lines.get(column)
      const list = listOf(column)
      if (!line && list) {
        const cards = cardsOf(column)
        for (const c of cards) for (const a of c.getAnimations?.() ?? []) a.finish()
        line = new SortLine(list, cards, cards.indexOf(el), { w: size.width, h: size.height })
        lines.set(column, line)
      }
      return line ?? null
    }
    const slip = carried(el, { grab: { x: x0, y: y0 } })
    el.style.opacity = '0.4'
    setHeld(true)
    let at: Element | null = null
    let to = -1
    // Another column is as much longer as the card is tall while it is over it, and the one it left goes shorter by that.
    const longer = (list: HTMLElement) => `${size.height + 2 * (parseFloat(getComputedStyle(list).rowGap) || 0)}px`
    const room = (list: HTMLElement | null, on: boolean) => {
      if (!list) return
      list.style.transition = motionOk() ? `padding-bottom ${MS.base}ms ${EASE.move}` : ''
      list.style.paddingBottom = on ? longer(list) : ''
    }
    // The card itself stands where it would go in its own column.
    const stand = (line: SortLine, place: number) => {
      const [p, b] = [line.place(place), line.boxes[line.from]!]
      el.style.transition = motionOk() ? `transform ${MS.base}ms ${EASE.move}` : 'none'
      el.style.transform = `translate3d(${p.x - b.x}px, ${p.y - b.y}px, 0)`
    }
    const leave = () => {
      const line = at && lines.get(at)
      if (line && at && at !== home) {
        line.show(null)
        room(listOf(at), false)
      }
      if (line && at === home) {
        line.show(line.from)
        stand(line, line.from)
      }
      at = null
      to = -1
      setOver(null)
    }
    const rest = () => {
      for (const [column, line] of lines) {
        line.clear()
        const list = listOf(column)
        if (list) Object.assign(list.style, { paddingBottom: '', transition: '' })
      }
      setOver(null)
    }
    const shown = () => void (el.style.opacity = '')
    const back = () => {
      glide(
        [...lines.keys()].flatMap((c) => listOf(c) ?? []),
        rest,
      )
      setHeld(false)
      slip.back(shown)
    }
    return {
      frame: (x, y) => {
        slip.put(x, y)
        const under = document.elementFromPoint(x, y)
        scrollNear(scrollers(under), x, y)
        const column = under?.closest(COLUMN) ?? null
        const next = column && live.current.takes(row, from, column.getAttribute('data-column')!) ? column : null
        if (next !== at) {
          leave()
          at = next
          setOver(next?.getAttribute('data-column') ?? null)
          if (next && next !== home && lineOf(next)) room(listOf(next), true)
        }
        const line = next && lineOf(next)
        if (!line) return
        const [o, p] = [line.origin(), slip.at()]
        const place = line.near({ x: p.x - o.x, y: p.y - o.y })
        if (place === to) return
        to = place
        line.show(place)
        if (next === home) stand(line, place)
      },
      drop: () => {
        if (!at) return back()
        const line = lines.get(at)
        const others = cardsOf(at).filter((c) => c !== el)
        const before = line ? (others[to]?.dataset.card ?? null) : undefined
        const into = at.getAttribute('data-column')!
        if (into === from && (!line || to === line.from)) return back()
        const o = line?.origin()
        const place = line && o ? { x: o.x + line.place(to).x, y: o.y + line.place(to).y } : undefined
        glide(
          [...lines.keys()].flatMap((c) => listOf(c) ?? []),
          () => {
            rest()
            live.current.onDrop(row, from, into, before)
          },
        )
        if (into !== from && motionOk()) {
          homeList.style.transition = 'none'
          homeList.style.paddingBottom = longer(homeList)
          void homeList.offsetHeight
          room(homeList, false)
        }
        // (The cards were put where they are by hand: nothing of the lists' own motion.)
        setHeld(false)
        // In its own column the card is there already; in another it comes once the page is changed.
        if (into === from) slip.back(shown)
        else {
          shown()
          slip.into(place)
        }
      },
      cancel: back,
    }
  }, [])
  return { over, held, lift }
}

// The ref of a card. `can`: whether it can be picked up now.
export function useCardRef(drag: BoardDrag, row: PageSummary, can: boolean) {
  const live = useRef({ drag, row })
  useLayoutEffect(() => {
    live.current = { drag, row }
  })
  return useCallback(
    (el: HTMLElement | null) => {
      if (!el || !can) return
      return pickable(el, () => ({ lift: (x, y) => live.current.drag.lift(el, live.current.row, x, y) }))
    },
    [can],
  )
}
