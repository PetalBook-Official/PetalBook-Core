import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import type { Editor } from '@tiptap/core'
import { useKeyboardOpen } from '@/hooks/use-visual-viewport'
import { scrollerOf, viewOf } from '@/lib/keepPlace'
import { KEYBOARD_MS, KEYBOARD_REST_MS, keyboardMove, keyboardTold, onKeyboardMove } from '@/lib/keyboardMove'
import { glide, listRoomOf, revealsFields } from '@/lib/listRoom'
import { flow, motionOk } from '@/lib/motion'
import { typedIn } from '@/lib/typedIn'
import { toolbarOf } from './toolbarOf'

// While the page is written in with the keyboard on the screen, wherever the editing bar is (barPlace.ts), the
// editor's page is laid out inside what the keyboard leaves in view, and nothing of it is placed by script while the
// page scrolls.
//
// The page's shell (the top bar, the page, and the row for the bar above the keyboard at its end) is fixed to the top of the layout
// viewport and is exactly as tall as the visual viewport (`--vvh`, written only when that height changes: the
// keyboard opening or closing, the phone turning). The page scrolls inside it, in its own scroller, and the bar is
// the shell's last row, in the normal flow: the browser's own scrolling moves nothing of it. The document cannot
// scroll then (`html[data-keyboard-shell]` hides its overflow, and the shell is out of the flow); iOS still pans
// the visual viewport to show the cursor when the keyboard opens, and so does Chrome on Android, so a pan is put back
// at once (rare and cheap once the document cannot scroll).
//
// While the keyboard moves (lib/keyboardMove) the shell is laid out to the end of what was in view, or will be: the text
// goes on behind the bar and the keyboard, with as much room below its end as they will take, so it scrolls no further
// than it will afterwards. The bar's own row is below that end, and only a transform brings the bar from where it stood
// to where it will be: out from behind the keyboard's upper edge, up with it, and down behind it again. The line with the
// cursor is scrolled to its place at once where the keyboard would cover it, and a transform of the text undoes that and
// runs out with the same time and curve. When the keyboard rests the shell takes its final height and the transforms go,
// in one step in which nothing on the screen changes place. So there are two layouts for each movement and none within
// it. News that come meanwhile start from where things stand at that moment.
//
// A phone's bar is there without the keyboard too, when a keyboard of its own is used: the shell is then as tall as the
// window, and follows the height as an on-screen keyboard comes and goes.
//
// Off again the moment the writing is over or the keyboard is gone (the editor loses the focus, the page can no longer
// be written, the page is left): the attributes go, and the document is scrolled to show what the scroller showed.
// Where there is no visual viewport there is no keyboard, and nothing is done.
//
// Where the keyboard leaves little height (`low`) the bars at the top go as it comes: the page's, and the format bar where
// nothing it does is wanted. They slide out of the top and back in with the keyboard, by the stylesheet (bars.css). The
// room of the top bar stays in the scroller, above the page, so that the words stand where they stood and nothing has to be
// scrolled. On the way back the bars are there again (`data-bars-back`) before the page is laid out without the keyboard, in
// the place they will have then, so none of the steps to that layout is seen.
//
// The shell is placed across the room the page has in the flow (its parent), or, given a `host` (the panel of a side
// peek), across that. How far down it begins (`--kb-top`) is the stylesheet's: a panel's bar has nothing of the window's
// top in it, so its shell starts under that (edges.css).

export const SHELL_ATTR = 'data-keyboard-shell'
// The keyboard is on its way down, or down: the bars at the top come back.
const BARS_BACK_ATTR = 'data-bars-back'
// While the text goes with the keyboard by a transform: the system's cursor would not (index.css hides it).
const TEXT_MOVING_ATTR = 'data-text-moving'

// What is placed against the text by others (the bubble over a selection, a link's and an image's popover) looks again
// when the window scrolls. When the page scrolls in a scroller of its own and not in the window, they are told when
// that scroller scrolls instead, once a frame. Returns what stops it.
export function forwardScroll(scroller: HTMLElement): () => void {
  let told = 0
  const onScroll = () => {
    if (told) return
    told = requestAnimationFrame(() => {
      told = 0
      window.dispatchEvent(new Event('scroll'))
    })
  }
  scroller.addEventListener('scroll', onScroll, { passive: true })
  return () => {
    scroller.removeEventListener('scroll', onScroll)
    cancelAnimationFrame(told)
  }
}

// Less than this covered is no keyboard (a row of keys that belongs to one on the desk).
const KEYBOARD_MIN = 120

// How long the keyboard may take to go once nothing has the focus.
const AHEAD_MS = 400

// A frame that comes so long after the one before (or the first after the keyboard began) has missed some of the way.
const LATE_FRAME_MS = 34

// The editors on the page, and the pages that are moving with the keyboard now: `aim` brings the line with the cursor to
// where the keyboard will not cover it, as a part of the movement.
const editors = new Set<Editor>()
const aims = new WeakMap<Element, () => void>()

// Where the cursor is. The browser's own word comes first: after a tap the editor hears of it a moment later, and the
// keyboard may be faster.
function caretOf(editor: Editor): { top: number; bottom: number } | null {
  const { view, state } = editor
  const { focusNode, focusOffset } = document.getSelection() ?? {}
  try {
    const at = focusNode && view.dom.contains(focusNode) ? view.posAtDOM(focusNode, focusOffset ?? 0) : null
    return view.coordsAtPos(at ?? state.selection.head)
  } catch {
    return null
  }
}

// The source's editor, where that is written in. (Not a block of code in the text.)
const sourceAt = (at: Element | null) => (at?.closest('.ProseMirror') ? null : (at?.closest('.cm-editor') ?? null))

// Where one writes in this box: the cursor of the text, or of the source; or else the field.
function writtenIn(box: Element): { top: number; bottom: number } | null {
  const at = document.activeElement
  if (at && box.contains(at)) {
    if (at.matches('input, textarea, select')) {
      // With the list it opens.
      const { top, bottom } = at.getBoundingClientRect()
      return { top, bottom: bottom + listRoomOf(at) }
    }
    // (The source draws its cursor itself, and some browsers' selection says nothing of it.)
    const source = sourceAt(at)
    if (source) return source.querySelector('.cm-cursor-primary')?.getBoundingClientRect() ?? null
  }
  const editor = [...editors].find((e) => !e.isDestroyed && box.contains(e.view.dom))
  return editor ? caretOf(editor) : null
}

// What of a scroller goes with its text: all but a bar that sticks to its top.
function textOf(box: Element): HTMLElement[] {
  const bar = box.querySelector('.bar-strip.sticky')
  return [...box.children].flatMap((el) => {
    if (!(el instanceof HTMLElement) || el === bar) return []
    return bar && el.contains(bar) ? textOf(el) : [el]
  })
}
// Whether a bar covers what is under it: not one that is on its way out.
const overlies = (bar: Element) => !bar.closest('[data-away]') && getComputedStyle(bar).visibility !== 'hidden'
const shiftOf = (el: HTMLElement | undefined) =>
  el ? parseFloat(getComputedStyle(el).translate.split(' ')[1] ?? '') || 0 : 0

// In frames: how long a pan must stay the same before it counts as left there, and how long it is watched.
const SAME = 5
const WATCHED = 10
// The view of a browser that left a pan there and took it back when the shell was shown: from then on one frame is enough.
const leaves = new WeakSet<VisualViewport>()

// The place the page has in the flow, which the shell takes, or the panel it is in.
// A `display: contents` wrapper has no box of its own: the nearest ancestor that has one is the place.
function hostOf(shell: HTMLElement, panel?: HTMLElement | null): HTMLElement {
  let host = panel ?? shell.parentElement ?? shell
  while (host.parentElement && getComputedStyle(host).display === 'contents') host = host.parentElement
  return host
}
// Inside its line and padding, which is what the place keeps clear at the window's sides (edges.css).
function acrossOf(host: HTMLElement): { left: number; width: number } {
  const box = getComputedStyle(host)
  const edge = (side: 'Left' | 'Right') =>
    (parseFloat(box[`border${side}Width`]) || 0) + (parseFloat(box[`padding${side}`]) || 0)
  const r = host.getBoundingClientRect()
  return { left: r.left + edge('Left'), width: r.width - edge('Left') - edge('Right') }
}

// The row of a bar that is made ahead (useBarAhead) is told where the shell will be: what the bar keeps clear at its sides,
// and with it the tools it has room for, go by that.
export function useBarAheadPlace(shellRef: RefObject<HTMLElement | null>, slot: HTMLElement | null, ahead: boolean) {
  useLayoutEffect(() => {
    const shell = shellRef.current
    if (!ahead || !slot || !shell) return
    const host = hostOf(shell)
    const place = () => {
      const { left, width } = acrossOf(host)
      slot.style.setProperty('--kb-left', `${left}px`)
      slot.style.setProperty('--kb-width', `${width}px`)
    }
    place()
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    sized?.observe(host)
    return () => {
      sized?.disconnect()
      slot.style.removeProperty('--kb-left')
      slot.style.removeProperty('--kb-width')
    }
  }, [shellRef, slot, ahead])
}

export function useKeyboardShell(
  shellRef: RefObject<HTMLElement | null>,
  scrollerRef: RefObject<HTMLElement | null>,
  on: boolean,
  // The top bar is out of the way: the page has the shell's whole height.
  low: boolean,
  hostRef?: RefObject<HTMLElement | null>,
  // Whether the bar stays at the bottom of the window when the keyboard goes. Else it goes down with it, out of sight.
  barStays?: () => boolean,
) {
  // Only asked as the shell comes: it stays as it is while the keyboard comes and goes under the bar of a phone.
  const keyboard = useKeyboardOpen()
  const now = useRef(keyboard)
  const wasOpen = useRef(keyboard)
  useLayoutEffect(() => {
    now.current = keyboard
  }, [keyboard])
  const stays = useRef(barStays)
  useLayoutEffect(() => {
    stays.current = barStays
  }, [barStays])
  // The room of the top bar comes into the scroller as that bar goes, and leaves it as it is back (bars.css): the browser
  // would take that for something new above the text, and scroll by it. Until the page has been laid out without the room.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    if (!low || !scroller) return
    scroller.style.overflowAnchor = 'none'
    return () =>
      void requestAnimationFrame(() => requestAnimationFrame(() => scroller.style.removeProperty('overflow-anchor')))
  }, [low, scrollerRef])
  // The panes of the source fill the height, and keep no room of the top bar (bars.css): they are scrolled by it. (Before the
  // effect below, which as it turns the shell on finds the bar as it is by then.)
  useLayoutEffect(() => {
    const shell = shellRef.current
    const bar = shell?.querySelector<HTMLElement>(':scope > header')
    const pane = sourceAt(document.activeElement)?.querySelector<HTMLElement>('.cm-scroller')
    if (!low || !bar || !shell || !pane || !shell.contains(pane)) return
    const was = pane.scrollTop
    pane.scrollTop -= bar.offsetHeight - (parseFloat(getComputedStyle(shell).paddingTop) || 0)
    const by = was - pane.scrollTop
    return () => void (pane.scrollTop += by)
  }, [low, shellRef])
  useLayoutEffect(() => {
    const shell = shellRef.current
    const scroller = scrollerRef.current
    const vv = typeof window === 'undefined' ? null : window.visualViewport
    if (!on || !shell || !scroller || !vv) return
    const root = document.documentElement

    // Across the page's width beside a sidebar (on a tablet).
    const host = hostOf(shell, hostRef?.current)
    let left = NaN
    let width = NaN
    const place = () => {
      const { left: x, width: w } = acrossOf(host)
      if (x !== left) shell.style.setProperty('--kb-left', `${(left = x)}px`)
      if (w !== width) shell.style.setProperty('--kb-width', `${(width = w)}px`)
    }
    // (In the page's own pixels: a browser may zoom the page out for a moment while the phone turns.)
    const inView = () => {
      const told = keyboardTold()
      if (told !== null) return root.clientHeight - told
      return vv.scale === 1 ? vv.height : vv.height * vv.scale
    }
    const windowSize = () => `${root.clientWidth}x${root.clientHeight}`
    let size = windowSize()
    let height = inView()
    // The window without the keyboard.
    // (Noted: asked between two writes, the browser would lay the page out for the answer.)
    let whole = 0
    const measure = () => (whole = Math.max(root.clientHeight, window.innerHeight))
    measure()
    // Down to where the shell is laid out: more than `height` while the keyboard moves.
    // (The keyboard may be on its way already when the page hears that it is written in.)
    const opens = now.current && (!wasOpen.current || keyboardMove().at + keyboardMove().ms > performance.now())
    let end = opens ? Math.max(height, whole) : height

    const slot = shell.querySelector<HTMLElement>(':scope > [data-bar-slot]')
    let running: Animation[] = []
    let resting: ReturnType<typeof setTimeout> | undefined
    let began = NaN
    const moving = () => resting !== undefined
    // The box the text scrolls in: the page's, or beside a source view the pane's.
    const textBox = () => {
      if (!scroller.querySelector('[data-full-height]')) return scroller
      const at = document.activeElement
      // (The source's own, also where its text is still short enough to need no scrolling.)
      const pane = at && (at.closest<HTMLElement>('.cm-scroller') ?? scrollerOf(at))
      return pane && scroller.contains(pane) ? pane : scroller
    }
    let padded: { box: HTMLElement; own: number; px: number } | null = null
    // What a box keeps free below its text by itself. (The page's own box keeps nothing in the shell: its classes say so.)
    const freeBelow = (box: HTMLElement) =>
      padded?.box === box
        ? padded.own
        : box === scroller && !shell.hasAttribute(SHELL_ATTR)
          ? 0
          : parseFloat(getComputedStyle(box).paddingBottom) || 0
    // (Asked once, before anything is written: taken away to be asked again, the scroller would lose its place at the end of
    // the text.)
    const pad = (box: HTMLElement | null, px: number, own = box ? freeBelow(box) : 0) => {
      if (padded && (padded.box !== box || px <= 0)) {
        padded.box.style.paddingBottom = ''
        padded = null
      }
      if (!box || px <= 0) return
      padded ??= { box, own, px }
      padded.px = px
      box.style.paddingBottom = `${padded.own + px}px`
    }
    // How far a box can be scrolled without what is added below its text.
    const natural = (box: HTMLElement) => box.scrollHeight - box.clientHeight - (padded?.box === box ? padded.px : 0)
    // The shell's height: to `end`, and the bar's row under that where it is not in its place.
    // `goes`: the height of a bar that goes for good. It lies below the shell's end and is no part of its height: as it is
    // taken away, which may be before the shell is or after, the box of the text stays as tall as it is. (Were it to grow by
    // that much for a moment, a text at its end would be scrolled back by it in one step.)
    const layOut = (more: number, goes = 0) => {
      root.style.setProperty('--vvh', `${height}px`)
      if (more) shell.style.setProperty('--kb-more', `${more}px`)
      else shell.style.removeProperty('--kb-more')
      if (slot) slot.style.marginBottom = goes ? `${-goes}px` : ''
    }
    let drawn = 0
    const stopRunning = () => {
      cancelAnimationFrame(drawn)
      running.forEach((a) => a.cancel())
      running = []
      if (slot) slot.style.translate = ''
    }
    const isUp = () => whole - height > KEYBOARD_MIN
    const inPlace = () => isUp() || !!stays.current?.()
    const barsBack = () => shell.toggleAttribute(BARS_BACK_ATTR, !isUp())
    // The stylesheet's transitions of the bars at the top begin with the next frame: by the keyboard's clock where that is
    // known, as in `run` below.
    const onTime = (at = motion.at) => {
      if (!motion.told || !motionOk()) return
      const bars = shell.querySelectorAll(':scope > header, [data-keyboard-scroller] .bar-strip.sticky')
      for (const a of [...bars].flatMap((bar) => bar.getAnimations?.() ?? []))
        if ('transitionProperty' in a) a.startTime = at - Number(a.effect?.getTiming().delay ?? 0)
    }
    // The upper edge of the bar as it was painted last. (At rest it is noted: the bar is another height without the
    // keyboard, where it reaches the window's end, and may have been given that already.)
    let stood = end
    const barTop = () => (moving() && slot?.offsetHeight ? slot.getBoundingClientRect().top : stood)
    // The way down, from the place the text had. One at its end stops as far before the end as the bar was high (`row`), where
    // that goes with the keyboard. `stayed`: it was to stay as the keyboard began to go.
    let way: { start: number; row: number; stayed: boolean } | null = null
    // With less motion the text stands still until the keyboard is down, and goes there then in one step.
    let held: HTMLElement | null = null
    const endOfWay = (box: HTMLElement) => Math.min(way?.start ?? Infinity, natural(box) - (way?.row ?? 0))
    const letGo = () => {
      if (held) held.scrollTop = Math.min(held.scrollTop, endOfWay(held))
      held = way = null
    }
    // Everything in its final place, with no transform.
    const rest = () => {
      clearTimeout(resting)
      resting = undefined
      aims.delete(scroller)
      stopRunning()
      shell.removeAttribute(TEXT_MOVING_ATTR)
      // (Asked before anything is written. The height and the room below the text go in one: were the page laid out between
      // them, a text at its end would have nowhere to be scrolled to, and lose its place.)
      const bar = slot?.offsetHeight ?? 0
      end = height
      // (A bar that went down behind the keyboard stays there until it is taken away with the shell.)
      const there = inPlace()
      if (way && !there) layOut(0, bar)
      else layOut(there ? 0 : bar)
      // (Before the room below the text goes: with it the end of the text is known without the browser's own scrolling.)
      letGo()
      pad(null, 0)
      stood = there ? height - bar : height
      shell.removeAttribute('data-moving')
    }
    // How far what is written in has to be scrolled up for the keyboard and the bar not to cover it, or down (less than 0)
    // for the format bar at the top of the page not to. (With the keyboard up only: the person may have scrolled away from it, and puts the keyboard away to read on there.)
    const covered = (box: HTMLElement) => {
      const at = isUp() ? writtenIn(box) : null
      if (!at) return 0
      const bar = slot?.offsetHeight ?? 0
      // A sheet that is up stands on the same end as the bar, and covers more.
      const sheet = slot?.querySelector('[data-keyboard-list]:not(.hidden)')?.getBoundingClientRect().height ?? 0
      const shift = shiftOf(textOf(box)[0])
      const below = at.bottom - shift - (height - Math.max(bar, sheet) - 8)
      // (Of what is taller than the room, its beginning.)
      const over = box.querySelector<HTMLElement>('.bar-strip.sticky')
      const top = box.getBoundingClientRect().top
      const free = over && overlies(over) ? over.getBoundingClientRect().bottom : top
      const most = at.top - shift - Math.max(top, free) - 8
      return most < 0 ? Math.max(most, Math.min(0, below)) : Math.max(0, Math.min(below, most))
    }
    // Scrolls it there, and says how far that was.
    const bring = () => {
      const box = textBox()
      const was = box.scrollTop
      const by = covered(box)
      if (by !== 0) box.scrollTop += by
      return box.scrollTop - was
    }
    // The source is scrolled there by the browser: it measures where its cursor is while its text moves, and a transform
    // would put it wrong.
    let slides: { box: HTMLElement; to: number } | null = null
    const slide = (box: HTMLElement) => {
      const by = covered(box)
      slides = by !== 0 ? { box, to: box.scrollTop + by } : null
      if (slides) box.scrollTo({ top: slides.to, behavior: 'smooth' })
    }
    const settle = () => {
      rest()
      if (slides) slides.box.scrollTop = slides.to
      slides = null
      bring()
    }
    // Runs an element from `from` px below its place to `to`, as far along as the keyboard is by now.
    const run = (el: HTMLElement, from: number, to: number) => {
      const { at, ms, ease, told } = motion
      const a = flow(el, [{ translate: `0 ${from}px` }, { translate: `0 ${to}px` }], { ms, ease, keep: true })
      // By the keyboard's clock where that is known, for from the next frame on it would be that much late. A time of the
      // page's own runs from that frame, so that no part of it goes unseen.
      if (told) a.startTime = at
      else a.currentTime = Math.max(0, performance.now() - at)
      running.push(a)
    }
    let motion = keyboardMove()
    // From where everything is on the screen to the layout for the new height. `first`: the shell has just come.
    // `bar`: only the bar has, and it was nowhere before.
    // All that is asked of the page is asked before the first write, and the rest after the last: between them the browser
    // would work out the styles of the whole text for each answer, which on a phone is the time of some frames.
    const go = (next: number, first?: { enter: () => void; show: () => void }, bar?: 'new') => {
      measure()
      const box = textBox()
      const from = first || bar ? end : barTop()
      const shift = first ? 0 : shiftOf(textOf(box)[0])
      const scrolled = box.scrollTop
      const row = slot?.offsetHeight ?? 0
      const own = freeBelow(box)
      const source = !!sourceAt(document.activeElement)
      const moves = motionOk()
      const news = keyboardMove()
      // The keyboard was up already, and only the bar is new: it comes up in its own time.
      motion = first && !opens && news.ms > 0 ? { ms: KEYBOARD_MS, ease: news.ease, at: performance.now() } : news
      began = news.at
      height = next
      const left = motion.at + motion.ms - performance.now()
      // (The cursor's color goes to all of the text: with the other writes it costs nothing more.)
      const carries = !!first && left > 0 && moves && !source && Math.abs(covered(box)) >= 0.5

      first?.enter()
      barsBack()
      end = Math.max(end, next)
      if (left <= 0 || (first && !isUp())) {
        rest()
        first?.show()
        bring()
        return
      }
      clearTimeout(resting)
      stopRunning()
      shell.setAttribute('data-moving', '')
      if (carries) shell.setAttribute(TEXT_MOVING_ATTR, '')
      const there = inPlace()
      const target = there ? height - row : height
      if (isUp()) way = held = null
      // (With less motion a browser's page has one step as it is: the shell goes as the writing ends.)
      else if (row && (moves || shell.hasAttribute('data-own-scroll')))
        way ??= { start: scrolled, row: 0, stayed: there }
      if (way && !way.stayed) way.row = Math.max(way.row, row)
      // (Room enough for the text to stand where it is.)
      const holds = !!way && !moves && !source
      pad(box, holds ? Math.max(end - from, padded?.px ?? 0) : end - target, own)
      if (way && !there) layOut(end - height, row)
      else layOut(end - height + row)
      if (slot && row) editBar(row)

      if (!isUp()) onTime()
      first?.show()
      const before = first ? box.scrollTop : scrolled
      resting = setTimeout(settle, left + KEYBOARD_REST_MS)

      if (slot && row) {
        const to = target - end
        if (moves) run(slot, from - end, to)
        else slot.style.translate = `0 ${to}px`
      }
      // The text: what the new layout, or the line with the cursor, takes the scroller by.
      let carried = shift
      const carry = (by: number) => {
        carried += by
        const carries = moves && !source && Math.abs(carried) >= 0.5
        shell.toggleAttribute(TEXT_MOVING_ATTR, carries)
        if (!carries) return
        textOf(box).forEach((el) => run(el, carried, 0))
      }
      if (holds) held = box
      else if (way && !there) box.scrollTop = Math.min(box.scrollTop, endOfWay(box))
      const led = box.scrollTop - before
      if (source && moves) {
        shell.removeAttribute(TEXT_MOVING_ATTR)
        slide(box)
      } else carry(led + bring())
      // The cursor may be put somewhere else on the way.
      aims.set(scroller, () => {
        if (source) return
        const text = textOf(box)
        const at = shiftOf(text[0])
        const by = bring()
        if (!by) return
        const texts = new Set<Element>(text)
        running = running.filter((a) => {
          const el = (a.effect as KeyframeEffect).target
          if (!el || !texts.has(el)) return true
          a.cancel()
          return false
        })
        carried = at
        carry(by)
      })

      // On the way up the page may be busy for longer than the keyboard waits, as on a slow phone. What the text has missed by
      // then it does not take in one step: it goes on from where it was seen, and that much is made up on the rest of the way.
      // (The bars at the top begin then. The one above the keyboard was not seen before, and is where that is.)
      // Only the first frames are looked at, until two have come in time.
      if (!motion.told || !moves || !isUp()) return
      let last = motion.at
      let seen = carried
      let inTime = 0
      const look = () => {
        // (The time of the frame, which is what is drawn: a frame that waited has an earlier one than the clock.)
        const now = Number(document.timeline?.currentTime ?? performance.now())
        const rest = motion.at + motion.ms - now
        if (now >= motion.at) {
          const late = now - last > LATE_FRAME_MS
          if (last === motion.at) onTime(late ? now : motion.at)
          if (rest <= 0) return
          const text = textOf(box)
          const at = shiftOf(text[0])
          const missed = seen - at
          inTime = late ? 0 : inTime + 1
          seen = at
          if (late && Math.abs(missed) >= 1 && shell.hasAttribute(TEXT_MOVING_ATTR)) {
            const way: Keyframe[] = [`0 ${missed}px`, '0 0'].map((translate) => ({ translate, composite: 'add' }))
            running.push(...text.map((el) => flow(el, way, { ms: rest, ease: motion.ease, keep: true })))
            seen += missed
          }
          last = now
        }
        if (inTime < 2) drawn = requestAnimationFrame(look)
      }
      drawn = requestAnimationFrame(look)
    }

    // The system may take the focus away only when the keyboard is on its way down: a bar that was to stay goes after all, and
    // the text goes the rest of the way with the keyboard, by the room that was kept for the bar.
    const goesAfterAll = () => {
      if (!way?.stayed || !moving() || isUp() || inPlace()) return
      const box = textBox()
      const to = endOfWay(box)
      const by = to - box.scrollTop
      layOut(end - height, slot?.offsetHeight ?? 0)
      if (held || by > -0.5) return
      box.scrollTop = to
      if (sourceAt(document.activeElement)) return
      shell.setAttribute(TEXT_MOVING_ATTR, '')
      const { at, ms, ease, told } = motion
      const from = (px: number): Keyframe[] =>
        [`0 ${px}px`, '0 0'].map((translate) => ({ translate, composite: 'add' }))
      for (const el of textOf(box)) {
        const a = flow(el, from(by), { ms, ease, keep: true })
        if (told) a.startTime = at
        else a.currentTime = Math.max(0, performance.now() - at)
        // From where it is seen now, on what is left of the keyboard's curve.
        const effect = a.effect as KeyframeEffect
        const gone = effect.getComputedTiming().progress ?? 1
        if (gone < 0.99) effect.setKeyframes(from(by / (1 - gone)))
        // (As good as down: until the last layout.)
        else {
          a.startTime = null
          a.currentTime = 0
          effect.updateTiming({ duration: Math.max(0, at + ms + KEYBOARD_REST_MS - performance.now()) })
          a.play()
        }
        running.push(a)
      }
    }
    // Where nothing that is typed in has the focus any more the keyboard is about to go, and the visual viewport says so only when it is on
    // its way. So the room behind it is laid out before, with the bar where it stands: nobody sees that. It is taken back
    // if the keyboard stays.
    const ahead = (e: FocusEvent) => {
      // (Not where the app or the window loses the focus as a whole: the page keeps its own.)
      // Nor for the bars' own buttons, which give it back.
      const to = e.relatedTarget
      if (way) queueMicrotask(goesAfterAll)
      const bars = to instanceof Element && to.closest('[data-editor-bar], [data-editor-toolbar]')
      if (typedIn(to) || bars || moving() || !isUp() || typedIn()) return
      const box = textBox()
      const bar = slot?.offsetHeight ?? 0
      end = Math.max(end, whole)
      shell.setAttribute('data-moving', '')
      pad(box, end - height + bar)
      layOut(end - height + bar)
      if (slot) slot.style.translate = `0 ${height - bar - end}px`
      resting = setTimeout(rest, AHEAD_MS)
    }

    // What is on the screen stays where it is: the top of the page, seen at `seen`, is put at the same place in the
    // scroller. iOS may pan as the keyboard opens, to show the cursor: that is left out, KeyboardBar shows the cursor's
    // line. With the keyboard up before (in the title, say) the pan is where the person is looking, and is kept.
    // (`scrollY` and the client coordinates have the pan in them on iOS, and not in every browser: only their sum is used.)
    // A page that scrolls in this box without the keyboard too (a panel's, and one in a phone app, ownScroll.ts) has its
    // place already.
    const own = /auto|scroll/.test(getComputedStyle(scroller).overflowY)
    const from = now.current && !wasOpen.current ? vv.pageTop - vv.offsetTop : vv.pageTop
    const seen = scroller.getBoundingClientRect().top + window.scrollY - from
    // Back to the top of the shell. `scrollTo` also takes back the pan on iOS, where `offsetTop` still says the old value
    // for a frame or a few; in Chrome on Android it does not, and only showing an element does. So the pan is watched:
    // once it has stayed the same for SAME frames and is still there, the shell is shown, and that no more once it did
    // not help. Where it helped, the next pan is answered after one frame, so that no jump is seen. A pan that goes on
    // changing is left alone after WATCHED frames, until the view says it scrolled again.
    let looking = 0
    let frames = 0
    let stuck = false
    const toTop = () => {
      window.scrollTo(0, 0)
      frames = WATCHED
      if (looking || stuck) return
      let last = NaN
      let same = 0
      const look = () => {
        looking = 0
        const pan = vv.offsetTop
        if (pan < 1 || vv.scale > 1.01) return
        same = pan === last ? same + 1 : 1
        last = pan
        if (same < (leaves.has(vv) ? 1 : SAME)) {
          if (--frames > 0) looking = requestAnimationFrame(look)
          return
        }
        stuck = true
        shell.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' })
        stuck = vv.offsetTop >= 1
        if (!stuck) leaves.add(vv)
      }
      looking = requestAnimationFrame(look)
    }
    // (Without a height, and without the room below its text, a box has nowhere to be scrolled to for a moment, and each look
    // at the page's sizes makes that so.)
    const inner = textBox()
    const kept = inner.scrollTop
    go(height, {
      enter: () => {
        place()
        layOut(end - height)
        shell.setAttribute(SHELL_ATTR, '')
        root.setAttribute(SHELL_ATTR, '')
      },
      show: () => {
        toTop()
        if (own || inner !== scroller) inner.scrollTop = kept
        if (!own) scroller.scrollTop = Math.max(0, scroller.getBoundingClientRect().top - seen)
      },
    })

    const onResize = () => {
      measure()
      const next = inView()
      const turned = size !== (size = windowSize())
      const { at, ms } = keyboardMove()
      if (turned || (Math.abs(next - height) < 2 && next !== height && !moving())) {
        // Another window, or nothing one can see: no movement.
        height = next
        barsBack()
        settle()
      } else if (next !== height || (moving() && at !== began && (ms === 0 || keyboardTold() !== null))) go(next)
      place()
      onScroll()
    }
    // The only thing done while scrolling, and only when the document was moved after all. (Zoomed in with two
    // fingers, the person moves about in it.)
    function onScroll() {
      if (!vv || vv.scale > 1.01) return
      if (vv.offsetTop !== 0 || window.scrollY !== 0) toTop()
    }
    // The bar comes and goes under a shell that is there already, between the text and another field of the page.
    let row = slot?.offsetHeight ?? 0
    const barChanged = () => {
      const now = slot?.offsetHeight ?? 0
      if (now === row) return
      const came = row === 0
      row = now
      if (moving()) return go(height, undefined, came ? 'new' : undefined)
      settle()
      if (came && isUp() && slot && keyboardMove().ms > 0 && motionOk())
        flow(slot, { translate: `0 ${now}px` }, { ms: KEYBOARD_MS, ease: keyboardMove().ease })
    }
    const barSized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(barChanged)
    if (slot) barSized?.observe(slot)
    // The page's place can change with no resize of the window (a sidebar opening beside it).
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    sized?.observe(host)
    // The window no longer scrolls: what is placed against the text is told when the page does (forwardScroll).
    // Nothing of the shell or the bar is moved by this.
    const stopForwarding = forwardScroll(scroller)
    const unhear = onKeyboardMove(onResize)
    vv.addEventListener('resize', onResize)
    vv.addEventListener('scroll', onScroll)
    window.addEventListener('resize', onResize)
    shell.addEventListener('focusout', ahead)
    // What is written in may be another place by now (a browser puts the cursor where it was tapped a moment late).
    const elsewhere = () => aims.get(scroller)?.()
    // Another field, with the keyboard up and at rest. (For the text and the source their editors see to it.)
    const toField = () => {
      if (aims.has(scroller)) return elsewhere()
      const box = textBox()
      const by = document.activeElement?.matches('input, textarea') ? covered(box) : 0
      if (by === 0) return
      glide(box, by)
    }
    shell.addEventListener('focusin', toField)
    // (And once more as its list is there: before that a short page may have had nowhere to be scrolled to.)
    const unreveal = revealsFields(scroller, toField)
    document.addEventListener('selectionchange', elsewhere)
    return () => {
      sized?.disconnect()
      barSized?.disconnect()
      stopForwarding()
      cancelAnimationFrame(looking)
      unhear()
      clearTimeout(resting)
      resting = undefined
      aims.delete(scroller)
      vv.removeEventListener('resize', onResize)
      vv.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onResize)
      shell.removeEventListener('focusout', ahead)
      shell.removeEventListener('focusin', toField)
      unreveal()
      document.removeEventListener('selectionchange', elsewhere)
      letGo()
      const shown = scroller.getBoundingClientRect().top - scroller.scrollTop
      stopRunning()
      pad(null, 0)
      shell.removeAttribute('data-moving')
      shell.removeAttribute(TEXT_MOVING_ATTR)
      shell.removeAttribute(BARS_BACK_ATTR)
      shell.style.removeProperty('--kb-more')
      if (slot) slot.style.marginBottom = ''
      shell.removeAttribute(SHELL_ATTR)
      root.removeAttribute(SHELL_ATTR)
      root.style.removeProperty('--vvh')
      shell.style.removeProperty('--kb-left')
      shell.style.removeProperty('--kb-width')
      // (A page that is being left has nothing to show.)
      if (scroller.isConnected && !own) {
        const top = scroller.getBoundingClientRect().top + window.scrollY
        window.scrollTo(0, Math.max(0, top - shown))
      }
    }
  }, [shellRef, scrollerRef, on, hostRef])
  // After the effect above, which asks how it was before.
  useLayoutEffect(() => {
    wasOpen.current = keyboard
  }, [keyboard])
}

const reveals = new WeakMap<Editor, () => void>()
// Brings the line with the cursor into view, a frame from now, while the page is in its shell (useCaretInView).
export const revealCaret = (editor: Editor) => reveals.get(editor)?.()

// Without the shell (a computer) the bars at the top of the page, or of its pane, lie over the line as well when the
// cursor goes up to one above the view. The same margins as in the shell; the scroll padding is there only while the
// text has the focus, for it is the whole page's.
function useCaretBelowBars(editor: Editor, on: boolean) {
  useEffect(() => {
    if (!on) return
    const room = () => {
      const scroller = scrollerOf(editor.view.dom)
      const under = viewOf(scroller).top - Math.max(0, scroller?.getBoundingClientRect().top ?? 0)
      return under > 0 ? under + 8 : 0
    }
    editor.view.setProps({
      scrollThreshold: {
        get top() {
          return room()
        },
        bottom: 0,
        left: 0,
        right: 0,
      },
      scrollMargin: {
        get top() {
          return room() || 5
        },
        bottom: 5,
        left: 5,
        right: 5,
      },
    })
    let padded: HTMLElement | null = null
    const unpad = () => {
      if (padded) padded.style.scrollPaddingTop = ''
      padded = null
    }
    // (Again with each move: the page may scroll in another box by then, and the bars have another height.)
    const pad = () => {
      const box = editor.isFocused ? (scrollerOf(editor.view.dom) ?? document.documentElement) : null
      if (box !== padded) unpad()
      padded = box
      if (box) box.style.scrollPaddingTop = `${room()}px`
    }
    editor.on('focus', pad)
    editor.on('blur', unpad)
    editor.on('selectionUpdate', pad)
    pad()
    return () => {
      editor.off('focus', pad)
      editor.off('blur', unpad)
      editor.off('selectionUpdate', pad)
      unpad()
      if (!editor.isDestroyed) editor.view.setProps({ scrollMargin: 5, scrollThreshold: 0 })
    }
  }, [editor, on])
}

// The line with the cursor stays in view while the page is in its shell. The format bar at the top of the page lies
// over the start of the scroller, so whatever scrolls the line into view is told to stop below it: the editor's own
// scrolling (typing, a block's move) by its scroll margin and threshold, and the browser's (an arrow key, a jump of its
// own) by the scroller's scroll padding. A move of the cursor that still ends under the bar is put right after it. And
// when the scroller gets shorter (the keyboard opening, the shell taking the page in, the phone turning) or a sheet
// comes up over the end of the page, the line is scrolled back into what is left. Never on a scroll.
export function useCaretInView(editor: Editor, on: boolean) {
  useCaretBelowBars(editor, !on)
  // (Before the shell comes, whose effect is a parent's and runs later.)
  useLayoutEffect(() => {
    editors.add(editor)
    return () => void editors.delete(editor)
  }, [editor])
  useEffect(() => {
    if (!on) return
    let frame = 0
    const scroller = editor.view.dom.closest<HTMLElement>('[data-keyboard-scroller]')
    // The height of the scroller's start that the bar covers: none where it is not there or is out of sight.
    const covered = () => {
      const toolbar = toolbarOf(editor)
      if (!scroller || !toolbar || !overlies(toolbar)) return 0
      return Math.max(0, toolbar.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top)
    }
    const room = () => {
      const under = covered()
      return under > 0 ? under + 8 : 0
    }
    const pad = () => {
      if (!scroller) return
      const under = room()
      scroller.style.scrollPaddingTop = under ? `${under}px` : ''
    }
    // (Read each time the editor scrolls, so the bar coming and going needs no telling. 5 is ProseMirror's own margin.)
    editor.view.setProps({
      scrollThreshold: {
        get top() {
          return room()
        },
        bottom: 0,
        left: 0,
        right: 0,
      },
      scrollMargin: {
        get top() {
          return room() || 5
        },
        bottom: 5,
        left: 5,
        right: 5,
      },
    })
    const caretNow = () => {
      if (editor.isDestroyed || !scroller) return null
      try {
        return editor.view.coordsAtPos(editor.state.selection.head)
      } catch {
        return null
      }
    }
    // While the page moves with the keyboard the line is a part of that, and is looked at again when it rests.
    const goes = () => {
      const aim = scroller && aims.get(scroller)
      aim?.()
      return !!aim
    }
    const show = () => {
      pad()
      if (goes()) return
      const caret = caretNow()
      if (!caret || !scroller) return
      const box = scroller.getBoundingClientRect()
      // A sheet that is up covers the end of the page: the line is kept above it, where there is room.
      const sheet = document.querySelector('[data-keyboard-list]:not(.hidden)')?.getBoundingClientRect()
      const bottom = sheet && sheet.height > 0 ? Math.min(box.bottom, sheet.top) : box.bottom
      const below = caret.bottom - (bottom - 8)
      const above = box.top + Math.max(8, room()) - caret.top
      if (below > 0) scroller.scrollTop += below
      else if (above > 0) scroller.scrollTop -= above
    }
    // After a move of the cursor, only what the bar hides: a line further off is somewhere the person scrolled away
    // from, and is left to the scrolling of whoever moved the cursor.
    const clear = () => {
      pad()
      if (goes()) return
      const caret = caretNow()
      const under = room()
      if (!caret || !scroller || !under) return
      const top = scroller.getBoundingClientRect().top
      const above = top + under - caret.top
      if (above > 0 && caret.bottom > top) scroller.scrollTop -= above
    }
    let after = 0
    const moved = () => {
      cancelAnimationFrame(after)
      after = requestAnimationFrame(clear)
    }
    editor.on('selectionUpdate', moved)
    editor.on('update', moved)
    reveals.set(editor, () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(show)
    })
    pad()
    // At once, before the new size is painted: a frame later the line would be seen to move a second time.
    // (Where there is no ResizeObserver, a test environment say, only the list opening is followed.)
    const ro = !scroller || typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(show)
    if (scroller) ro?.observe(scroller)
    return () => {
      reveals.delete(editor)
      editor.off('selectionUpdate', moved)
      editor.off('update', moved)
      cancelAnimationFrame(frame)
      cancelAnimationFrame(after)
      ro?.disconnect()
      if (scroller) scroller.style.scrollPaddingTop = ''
      if (!editor.isDestroyed) editor.view.setProps({ scrollMargin: 5, scrollThreshold: 0 })
    }
  }, [editor, on])
}

// What floats at the bottom of the window (a message, the label of the connection) keeps above the bar there.
// (The shell says it as it lays the page out for the bar: said a frame later it is one more change for the whole page.)
const editBar = (height: number) => document.documentElement.style.setProperty('--edit-bar', `${height}px`)
export function useEditBarHeight(bar: HTMLElement | null) {
  useEffect(() => {
    if (!bar) return
    const seen = new ResizeObserver(() => editBar(bar.offsetHeight))
    seen.observe(bar)
    return () => {
      seen.disconnect()
      document.documentElement.style.removeProperty('--edit-bar')
    }
  }, [bar])
}
