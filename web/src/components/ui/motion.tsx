import {
  useCallback,
  Children,
  Component,
  createRef,
  isValidElement,
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from 'react'
import { cn } from 'cn'
import {
  arrive,
  follow,
  leaveSame,
  settleFades,
  spotOf,
  usePlaceholder,
  Waiting,
  type Spot,
} from '@/components/ui/arrive'
import { dropCover, HOLD_MS, liftCover, raisePageCover } from '@/components/ui/cover'
import { makeGhost, showSpinner, spinnerShown } from '@/components/ui/exitGhost'
import { PHONE, sliding } from '@/components/ui/slide'
import { whenDrawn } from '@/lib/drawn'
import { giveKeyboard, keepKeyboard } from '@/lib/keepKeyboard'
import { EASE, flow, motionOk, MS, ROOM, SHIFT, typing } from '@/lib/motion'
import { underPicture } from '@/lib/pageBack'
import { drawnMove } from '@/lib/pageMotion'

// The shared pieces of the app's motion (docs/design/motion.md). In every one of them React puts the finished page in
// place first, and the motion is a layer over it: focus, values and what a screen reader finds are right in the first
// frame, nothing waits for a motion to end, and without motion the page is the same.

// --- what was waited for ------------------------------------------------------------

// What stands in for content that is not there yet, and then the content: `waiting` is the placeholder for as long as
// there is one to show, else false. It shows after a moment, so a quick answer never shows it, and the content fades in
// where it was, without a wrapper around it. An answer that is there from the start is simply drawn, and reading it
// again plays nothing. A part that shows nothing while it waits has no placeholder: it is given `pb-fade`.
// The shapes of components/skeletons and the bars of ui/skeleton do this by themselves: a component that starts with
// `if (query.isPending) return <SectionSkeleton />` needs nothing more. This is for words, spinners and nothing at all.
export function Arrive({
  waiting,
  children,
  className,
}: {
  waiting: ReactNode
  children?: ReactNode
  // Of the box around the placeholder.
  className?: string
}) {
  return waiting ? <Placeholder className={className}>{waiting}</Placeholder> : children
}

function Placeholder({ children, className }: { children: ReactNode; className?: string }) {
  const place = usePlaceholder()
  return (
    <div className={className} {...place}>
      <Waiting.Provider value>{children}</Waiting.Provider>
    </div>
  )
}

// A page, a tab or a view that takes the place of another in the element this is the ref of: what is in it fades in
// when `on` changes, whether it was there already (from the cache) or not. Not when it is first drawn. An element that
// has a ref already gives it. `still` says whether a whole page comes in at all: it may be on its way already (ui/slide).
export function useOpening<T extends HTMLElement>(on: string, given?: RefObject<T | null>, still?: () => boolean) {
  const own = useRef<T>(null)
  const root = given ?? own
  const shown = useRef(on)
  const latest = useRef(still)
  useLayoutEffect(() => {
    latest.current = still
  })
  useLayoutEffect(() => {
    if (shown.current === on) return
    shown.current = on
    // What a person writes changes nothing with a motion (how the text is saved, in the bar over it).
    if (!root.current) return
    const parts = [...root.current.children]
    const there = latest.current?.() ?? false
    arrive(parts, undefined, !there && !typing())
    if (there && motionOk()) settleFades(parts)
  }, [on, root])
  return root
}

// What stands both in a placeholder and in what comes in its place (the title of a page): spread on both, with the same
// `key`, it stays while the rest fades in.
export function useStays(key: string) {
  const held = useRef<HTMLDivElement | null>(null)
  const ref = useCallback((el: HTMLDivElement | null) => {
    if (!el && held.current) leaveSame(held.current)
    held.current = el
  }, [])
  return { ref, 'data-stands': 'same', 'data-same': key } as const
}

// Words that become others where they stand (a title, the name in a trail): the element this is the ref of fades in when
// `on` changes.
export function useChanging<T extends HTMLElement>(on: string) {
  const el = useRef<T>(null)
  const shown = useRef(on)
  useLayoutEffect(() => {
    if (shown.current === on) return
    shown.current = on
    if (el.current) arrive([el.current], undefined, !typing())
  }, [on])
  return el
}

// --- open and close ---------------------------------------------------------------

// Something that needs room of its own: a message, a section, a captcha. Opening pushes what is below it, closing lets
// it come back. While it closes it keeps its last content, for the eye only; closed, it is not in the page at all.
// `edge` is for what fills its parent from side to side, with nothing at its sides to spare (a banner).
// The gap of its parent, a flex column or a grid of one column, opens and closes with it.
export class Reveal extends Component<
  { open: boolean; children: ReactNode; className?: string; edge?: boolean },
  { phase: 'open' | 'closing' | 'closed'; content: ReactNode }
> {
  state = { phase: 'closed' as 'open' | 'closing' | 'closed', content: null as ReactNode }
  private root = createRef<HTMLDivElement>()
  private motion: Animation | null = null
  // The gap in a grid.
  private gap: Animation | null = null
  // The motion that runs goes from this much open to that much (0 to 1).
  private span = [0, 0]

  static getDerivedStateFromProps(
    p: { open: boolean; children: ReactNode },
    s: { phase: 'open' | 'closing' | 'closed' },
  ) {
    if (p.open) return { phase: 'open', content: p.children }
    if (s.phase === 'open') return motionOk() ? { phase: 'closing' } : { phase: 'closed', content: null }
    return null
  }

  // Open from the start is simply there.
  componentDidUpdate(_: unknown, prev: { phase: string }) {
    const el = this.root.current
    const { phase } = this.state
    if (phase === 'closed') this.dropGap()
    if (!el || phase === prev.phase) return
    const to = phase === 'open' ? 1 : 0
    let from = 1 - to
    // Turned round halfway: it goes back from where it is.
    if (this.motion) {
      const done = this.motion.effect?.getComputedTiming().progress ?? 1
      from = this.span[0] + (this.span[1] - this.span[0]) * done
      this.motion.cancel()
      this.motion = null
    }
    const parent = getComputedStyle(el.parentElement!)
    const space = parseFloat(parent.rowGap) || 0
    const gap = parent.display.endsWith('flex') ? space : 0
    const at = (open: number) => ({
      gridTemplateRows: `${open}fr`,
      opacity: `${open}`,
      marginTop: `${-gap * (1 - open)}px`,
    })
    // Shut is also its own style while it closes, so nothing shows between the end of the motion and its removal.
    Object.assign(el.style, to ? { gridTemplateRows: '', opacity: '', marginTop: '' } : at(0))
    if (!motionOk() || (to && sliding())) return
    this.span = [from, to]
    const m = flow(el, [at(from), at(to)], { ms: to ? MS.base : MS.fast, ease: EASE.move })
    m.id = ROOM
    m.onfinish = () => {
      if (this.motion !== m) return
      this.motion = null
      if (this.state.phase === 'closing') this.setState({ phase: 'closed', content: null })
    }
    this.motion = m
    this.dropGap()
    // A row of a grid cannot be less than nothing, so the gap is taken from the row before.
    const before = el.previousElementSibling
    if (space === 0 || !parent.display.endsWith('grid') || parent.gridTemplateColumns.includes(' ')) return
    if (!(before instanceof HTMLElement)) return
    const own = parseFloat(getComputedStyle(before).marginBottom) || 0
    const less = (open: number) => ({ marginBottom: `${own - space * (1 - open)}px` })
    this.gap = flow(before, [less(from), less(to)], { ms: to ? MS.base : MS.fast, ease: EASE.move, keep: !to })
    this.gap.id = ROOM
  }

  private dropGap() {
    this.gap?.cancel()
    this.gap = null
  }

  componentWillUnmount() {
    this.motion?.cancel()
    this.motion = null
    this.dropGap()
  }

  render() {
    const { phase, content } = this.state
    if (phase === 'closed') return null
    const closing = phase === 'closing'
    return (
      <div
        ref={this.root}
        data-slot="reveal"
        inert={closing}
        aria-hidden={closing || undefined}
        className={cn('grid min-w-0 grid-cols-[minmax(0,1fr)]', this.props.className)}
      >
        {/* Four pixels of room, given back by the margin: a focus ring is not cut off. */}
        {/* A row that is lifted out of a list in it has its shadow whole. */}
        {/* The bar of a changed field (settings/Changed) stands outside its box: only the height is cut then. */}
        <div
          className={cn(
            'min-h-0 overflow-clip has-data-changed:overflow-x-visible has-data-lifted:overflow-visible',
            !this.props.edge && '-m-1 p-1',
          )}
        >
          {content}
        </div>
      </div>
    )
  }
}

// --- step to step -------------------------------------------------------------------

interface Box {
  x: number
  y: number
  w: number
  h: number
}
interface Part {
  node: HTMLElement
  box: Box
  opacity: string
  // What it takes from the elements around it, which its copy will not have.
  ink: Record<string, string>
  spinner: string
}
interface Shot {
  root: HTMLElement
  top: number
  height: number
  // What around it is scrolled, and how far.
  scrolled: [Element, number][]
  depth: number
  at: number
  parts: Part[]
}

const INK = ['textAlign', 'color', 'fontSize', 'fontWeight', 'lineHeight'] as const
// How long the last surface may be gone for the next to take over from it.
const HANDOVER_MS = 1000
const CALM_BEYOND = 128
let handover: (Shot & { join: string }) | null = null

const carryOf = (el: HTMLElement) => el.dataset.carry

// What moves on its own: each child, or, where something in it is carried from step to step, its children in turn.
function split(el: Element): HTMLElement[] {
  if (!(el instanceof HTMLElement) || 'motionGhost' in el.dataset || 'motionRoom' in el.dataset) return []
  if (carryOf(el) === undefined && el.querySelector('[data-carry]')) return [...el.children].flatMap(split)
  return [el]
}

function look(root: HTMLElement, depth: number): Shot {
  const r = root.getBoundingClientRect()
  const parts = [...root.children].flatMap(split).map((node) => {
    const b = node.getBoundingClientRect()
    const s = getComputedStyle(node)
    return {
      node,
      box: { x: b.left - r.left, y: b.top - r.top, w: b.width, h: b.height },
      opacity: s.opacity,
      ink: Object.fromEntries(INK.map((k) => [k, s[k]])),
      spinner: spinnerShown(node),
    }
  })
  const scrolled: [Element, number][] = []
  for (let el = root.parentElement; el; el = el.parentElement) if (el.scrollTop > 0) scrolled.push([el, el.scrollTop])
  // What is there for the browser alone (a password manager's field) has no look.
  return {
    root,
    top: r.top,
    height: r.height,
    scrolled,
    depth,
    at: performance.now(),
    parts: parts.filter((p) => p.box.w > 1),
  }
}

// One surface with several stages. When `step` changes, what is on both steps moves to its new place, what is new comes
// in and what is gone goes out, the way the depth says (deeper comes from the right), and the surface's height follows.
// Two different elements with one `data-carry` name count as one that moved. Nothing is measured unless the step
// changes, so typing costs nothing. A surface that takes over from one that has just left (another page of the
// same kind, which `join` names) goes on from its height. It is a flex column: the height is moved by an empty last item
// that shrinks to nothing (or grows from less than nothing), so the surface always has the height of its content, and
// a message or a captcha that opens meanwhile has its room.
// `shift` is for one whose steps are pages of their own, all alike in shape: they travel that far instead of a little.
// `pages`: on a phone each step is the page, and all of it but the mark goes the width of the screen, as one does
// (ui/slide).
export class Steps extends Component<
  { step?: string; depth?: number; join?: string; shift?: number; pages?: boolean } & ComponentProps<'div'>
> {
  private root = createRef<HTMLDivElement>()
  private running: Animation[] = []
  private unwait: (() => void) | undefined
  // What is to start once the step is drawn.
  private held: ((start: boolean) => void)[] | null = null
  // The keyboard is kept as it is for this slide (lib/keepKeyboard).
  private keeps = false
  private ghosts: HTMLElement | null = null
  // The slide of a whole page that runs: where its page came from, a motion of it, and those of the page that leaves.
  private slide: { from: number; motion?: Animation; leaving: Animation[] } | null = null
  private room: HTMLElement | null = null

  private get depth() {
    return this.props.depth ?? 0
  }

  componentDidMount() {
    const root = this.root.current
    const before = handover?.join === this.props.join ? handover : null
    if (before) handover = null
    // The same surface, taken out and put back (strict mode): it goes on with what it was doing, and what was still to
    // begin is waited for again.
    if (this.held) return this.whenDrawn()
    if (!root || before?.root === root || !motionOk()) return
    if (before && performance.now() - before.at < HANDOVER_MS) return this.play(before, 0)
    if (!this.props.join) return
    // The first of its kind: the frame and the mark stand, the rest arrives.
    for (const p of look(root, 0).parts)
      if (carryOf(p.node) !== 'mark')
        this.running.push(flow(p.node, { opacity: 0, transform: `translateY(${SHIFT}px)` }))
  }

  // On a phone, with a way to go: the step is the page.
  private isPage = (depth: number) => !!this.props.pages && depth !== this.depth && window.matchMedia(PHONE).matches

  getSnapshotBeforeUpdate(prev: { step?: string; depth?: number }): Shot | null {
    if (prev.step === this.props.step || !this.root.current || !motionOk()) return null
    const depth = prev.depth ?? 0
    const shot = look(this.root.current, depth)
    if (!this.isPage(depth)) return shot
    this.keeps = keepKeyboard(this.root.current)
    // All of it goes, also what the next step has: copies of it as it still is.
    return { ...shot, parts: shot.parts.map((p) => ({ ...p, node: makeGhost(p.node) })) }
  }

  componentDidUpdate(_: unknown, __: unknown, before: Shot | null) {
    if (before) this.play(before, Math.sign(this.depth - before.depth))
  }

  componentWillUnmount() {
    this.unwait?.()
    if (this.keeps) giveKeyboard()
    const root = this.root.current
    const { join } = this.props
    if (!root || !join || !motionOk()) return
    const shot = look(root, this.depth)
    // The page itself is let go: what is kept of it for a moment are copies, with nothing typed in them.
    handover = { ...shot, join, parts: shot.parts.map((p) => ({ ...p, node: makeGhost(p.node) })) }
  }

  private play(before: Shot, dir: number) {
    const root = this.root.current!
    // (For this slide, and not for the one that is cut short.)
    const { keeps } = this
    this.keeps = false
    // An answer that comes while the page is still on its way: what it brings joins the page, and the page before goes on.
    const going = dir === 0 ? this.onItsWay() : null
    this.rest(going?.leaving)
    this.keeps = keeps
    // What is still opening or closing inside is done at once, so that the new step is measured as it will be.
    for (const a of root.getAnimations?.({ subtree: true }) ?? []) if (a.id === ROOM) a.finish()
    const after = look(root, this.depth)
    // The new step is shorter, and the page could not stay scrolled as far as it was.
    const pulled = before.scrolled.filter(
      ([el, top]) => el.scrollTop < top && el.scrollTop >= el.scrollHeight - el.clientHeight - 1,
    )
    const old = new Set(before.parts)
    const layer = this.ghosts ?? document.createElement('div')
    layer.dataset.motionGhost = ''
    layer.setAttribute('inert', '')
    layer.setAttribute('aria-hidden', 'true')
    layer.style.cssText = 'position:absolute;inset:0;margin:0;pointer-events:none'
    const page = dir !== 0 && this.isPage(before.depth)
    const far = page ? window.innerWidth : this.props.shift
    const asPage = going ? { ms: going.left, ease: EASE.move } : { ms: MS.page, ease: EASE.page }
    // What was waited for is there: the mark goes to its place, and the rest comes in, as calmly. So does a card whose
    // height changes much (to the wait for the browser, and back): it stands in the middle of its page, so all that
    // stays travels half of that, and most of the way at once on the curve of a small change.
    const calm = page || (!!this.props.pages && (dir === 0 || Math.abs(before.height - after.height) > CALM_BEYOND))
    const side = dir * (far ?? SHIFT)
    const slide: NonNullable<typeof this.slide> | null = page ? { from: side, leaving: [] } : null
    if (slide) this.slide = slide
    // As far on the way as the page is, in the same motion.
    const join = (el: HTMLElement) => {
      const m = flow(el, { transform: `translateX(${going!.from}px)` }, { ms: MS.page, ease: EASE.page })
      m.currentTime = going!.at
      this.running.push(m)
      this.slide!.motion = m
    }

    const leave = (p: Part, to: Keyframe, how: { ms: number; ease: string }) => {
      const ghost = makeGhost(p.node)
      showSpinner(ghost, p.spinner)
      Object.assign(ghost.style, p.ink, {
        position: 'absolute',
        boxSizing: 'border-box',
        margin: '0',
        inset: 'auto',
        left: `${p.box.x - root.clientLeft - (going && carryOf(p.node) !== 'mark' ? going.x : 0)}px`,
        top: `${p.box.y - root.clientTop}px`,
        width: `${p.box.w}px`,
        height: `${p.box.h}px`,
        opacity: '0',
      })
      layer.append(ghost)
      return () => {
        const from = { opacity: p.opacity, ...(going ? {} : { transform: 'none' }) }
        if (going && carryOf(p.node) !== 'mark') join(ghost)
        this.move(ghost, [from, { opacity: page ? p.opacity : 0, ...(going ? {} : to) }], how, (m) =>
          slide?.leaving.push(m),
        )
      }
    }
    const starts: (() => void)[] = []
    if (calm && !going) this.held = []

    for (const p of after.parts) {
      const same = before.parts.find((o) => o.node === p.node)
      const name = carryOf(p.node)
      // (Of a page only the mark stands.)
      const carried = page ? name === 'mark' : name !== undefined
      const from = same ?? (carried ? before.parts.find((o) => carryOf(o.node) === name) : undefined)
      if (!from) {
        starts.push(() => {
          if (going) return join(p.node)
          this.move(
            p.node,
            { ...(page ? {} : { opacity: 0 }), transform: `translateX(${side}px)` },
            page ? asPage : far ? { ms: MS.slow, ease: EASE.move } : { ms: calm ? MS.slow : MS.fast, delay: 75 },
            (m) => slide && (slide.motion ??= m),
          )
        })
        continue
      }
      old.delete(from)
      const joins = going !== null && name !== 'mark'
      // Words in the middle of their box stay there, however wide the box is on each step.
      const mid = p.ink.textAlign === 'center' ? (from.box.w - p.box.w) / 2 : 0
      const [x, y] = [from.box.x - p.box.x + mid - (joins ? going.x : 0), from.box.y - p.box.y]
      const moved = Math.abs(x) > 0.5 || Math.abs(y) > 0.5
      const faint = same !== undefined && from.opacity !== p.opacity
      if (joins) starts.push(() => join(p.node))
      if (moved || faint)
        starts.push(() =>
          this.move(
            p.node,
            {
              // (Its own way, beside the one it has with the page.)
              ...(moved ? (joins ? { translate: `${x}px ${y}px` } : { transform: `translate(${x}px, ${y}px)` }) : {}),
              ...(faint ? { opacity: from.opacity } : {}),
            },
            calm ? asPage : { ease: EASE.move },
          ),
        )
      // The one it was goes along and fades over it.
      if (!same && !makeGhost(from.node).isEqualNode(makeGhost(p.node)))
        starts.push(leave(from, { transform: `translate(${-x}px, ${-y}px)` }, { ms: MS.base, ease: EASE.move }))
    }
    // Still in the page, though cut up another way: it has not left.
    for (const p of old)
      if (!root.contains(p.node))
        starts.push(
          leave(
            p,
            { transform: `translateX(${-side}px)` },
            page ? asPage : { ms: far ? MS.base : calm ? MS.slow : MS.fast, ease: far ? EASE.move : 'ease-out' },
          ),
        )

    // What is beside the screen does not make the page scroll sideways.
    if (page || going) root.style.overflowX = 'clip'
    if (layer.childElementCount) {
      if (!layer.isConnected) root.append(layer)
      this.ghosts = layer
    }
    for (const start of starts) start()
    const more = before.height - after.height
    if (Math.abs(more) > 0.5) {
      // Only what is below is cut off: at the sides a focus ring may reach over the edge.
      // (Nothing of a page: it is on the ground of the window.)
      if (!page && !going) root.style.overflowY = 'clip'
      const gap = parseFloat(getComputedStyle(root).rowGap) || 0
      const room = document.createElement('div')
      room.dataset.motionRoom = ''
      room.setAttribute('aria-hidden', 'true')
      room.style.cssText = `order:9999;pointer-events:none;margin-top:${-gap}px`
      root.append(room)
      this.room = room
      this.move(
        room,
        [{ marginTop: `${more - gap}px` }, { marginTop: `${0 - gap}px` }],
        calm ? asPage : { ease: EASE.move },
        // (A sheet goes with this height, and does not move for it by itself: ui/sheetHeight.)
        (m) => (m.id = ROOM),
      )
    }
    // At its old height again, the page is scrolled as it was, and the browser takes that back as the height goes.
    for (const [el, top] of pulled) el.scrollTop = top
    // Scrolled for another reason (to the new field): the surface goes there from where it was.
    const jumped = before.root === root ? before.top - root.getBoundingClientRect().top : 0
    if (Math.abs(jumped) > 0.5)
      this.move(root, { transform: `translateY(${jumped}px)` }, calm ? asPage : { ease: EASE.move })
    if (this.held) this.whenDrawn()
    else this.untilDone()
  }

  // Starts one motion of a step, or, while they are held, puts the element where the motion begins. By its own style: a
  // motion that is started and stopped at its first frame was not drawn there by every phone.
  // `began` is told the motion.
  private move(
    el: HTMLElement,
    frames: Keyframe | Keyframe[],
    how: Parameters<typeof flow>[2],
    began?: (m: Animation) => void,
  ) {
    const start = () => {
      const m = flow(el, frames, how)
      this.running.push(m)
      began?.(m)
    }
    if (!this.held) return start()
    const first = Object.entries((Array.isArray(frames) ? frames[0] : frames)!) as [string, string | number][]
    const kept = first.map(([name]) => [name, el.style[name as 'transform']] as const)
    const transition = el.style.transition
    // (A button would go there by a transition of its own.)
    el.style.transition = 'none'
    for (const [name, value] of first) el.style[name as 'transform'] = `${value}`
    this.held.push((starts) => {
      for (const [name, value] of kept) el.style[name as 'transform'] = value
      if (starts) start()
      // The style is worked out with none, so nothing is left for a transition to do.
      void getComputedStyle(el).transform
      el.style.transition = transition
    })
  }

  private untilDone() {
    const mine = this.running
    void Promise.allSettled(mine.map((a) => a.finished)).then(() => this.running === mine && this.rest())
  }

  // The new step is laid out and drawn for the first time in the frame its motion would begin in. That takes a phone so
  // long that a good part of the way was over when the next frame came. So it begins once frames follow each other; until
  // then the screen shows what it showed before.
  private whenDrawn() {
    this.unwait = whenDrawn(() => {
      this.letGo(true)
      this.untilDone()
    })
  }

  private letGo(start: boolean) {
    const held = this.held
    this.held = null
    held?.forEach((go) => go(start))
  }

  // How far a page is that slides, if one does. One that waits to be drawn begins now.
  private onItsWay() {
    const { slide } = this
    if (!slide) return null
    if (this.held) {
      this.unwait?.()
      this.letGo(true)
    }
    const at = Number(slide.motion?.currentTime ?? 0)
    const x = slide.from * (1 - (slide.motion?.effect?.getComputedTiming().progress ?? 0))
    return { from: slide.from, leaving: slide.leaving, at, x, left: Math.max(MS.page - at, 0) }
  }

  // Everything in its final state, now. `leaving`: but for the page that leaves, which goes on.
  private rest(leaving?: Animation[]) {
    this.unwait?.()
    this.letGo(false)
    if (this.keeps) giveKeyboard()
    this.keeps = false
    const was = this.running
    this.running = [...(leaving ?? [])]
    for (const a of was) if (!leaving?.includes(a)) a.cancel()
    if (!leaving) {
      this.slide = null
      this.ghosts?.remove()
      this.ghosts = null
    }
    this.room?.remove()
    this.room = null
    if (this.root.current) this.root.current.style.overflowX = this.root.current.style.overflowY = ''
  }

  render() {
    const { step: _step, depth: _depth, join: _join, shift: _shift, pages: _pages, className, ...props } = this.props
    void [_step, _depth, _join, _shift, _pages]
    return <div ref={this.root} {...props} className={cn('relative *:shrink-0', className)} />
  }
}

// --- rows -----------------------------------------------------------------------------

// Whether two orders of the same things differ by one of them having been moved.
function oneMoved<T>(a: T[], b: T[]): boolean {
  const i = a.findIndex((x, n) => x !== b[n])
  if (i < 0) return true
  const without = (list: T[], x: T) => list.filter((y) => y !== x)
  return [a[i], b[i]].some((x) => {
    const [p, q] = [without(a, x), without(b, x)]
    return p.every((y, n) => y === q[n])
  })
}

interface Before {
  at: Map<HTMLElement, DOMRect>
  box: DOMRect
  spot: Spot | null
}

// A list whose rows come, go and change places while it is looked at: a new row fades in, one that is gone fades out
// where it was, and the others move to their new places. Each child is a row, with a key. Nothing is measured unless the
// keys (or `on`) change. A list that became another one (nothing in common, or sorted anew) fades in as a whole.
// `on` is for rows that are the same and change their size (the value of a chip, a line of details): when it changes, the
// others move as well. `box`: the ref of the list itself, for one that is scrolled.
// Rows that follow the words of a search as they are typed stay still by themselves (lib/motion, `typing`); `still` is
// for another reason to, such as a hand that drags them.
export class Rows extends Component<
  {
    as?: 'ul' | 'ol' | 'div' | 'tbody'
    on?: string
    box?: RefObject<HTMLDivElement | null>
    still?: boolean
  } & Omit<ComponentProps<'div'>, 'ref'>
> {
  private own = createRef<HTMLDivElement>()
  private get root(): RefObject<HTMLElement | null> {
    return this.props.box ?? this.own
  }
  private running: Animation[] = []
  private layer: HTMLElement | null = null

  private static keys(children: ReactNode) {
    const keys: (string | null)[] = []
    Children.forEach(children, (c) => void (isValidElement(c) && keys.push(c.key)))
    return keys.join('\n')
  }

  getSnapshotBeforeUpdate(prev: { children?: ReactNode; on?: string }): Before | null {
    const root = this.root.current
    if (!root || this.props.still) return null
    if (prev.on === this.props.on) {
      if (prev.children === this.props.children) return null
      if (Rows.keys(prev.children) === Rows.keys(this.props.children)) return null
    }
    if (typing() || !motionOk() || sliding()) return null
    // Where they are now, halfway to a place if need be; the box as it will be left.
    const at = new Map(this.rows().map((el) => [el, el.getBoundingClientRect()]))
    const spot = spotOf(root)
    this.rest()
    return { at, box: root.getBoundingClientRect(), spot }
  }

  componentDidUpdate(_: unknown, __: unknown, was: Before | null) {
    const root = this.root.current
    if (!root || !was) return
    const { at: before, box } = was
    const now = this.rows()
    // What is below the list goes along with its end, also where words ("none yet") or a placeholder had the room.
    const end = was.spot && follow(was.spot)
    if (end) this.running.push(end)
    // (After that: the room that is handed over may move the list itself, in the middle of a line.)
    const box2 = root.getBoundingClientRect()
    const kept = now.filter((el) => before.has(el))
    const old = [...before.keys()].filter((el) => el.isConnected)
    // With nothing left, what was there fades out; with other rows in its place, they fade in.
    // (One thing for one other is no list: the one fades out as the other fades in.)
    const another = kept.length === 0 && before.size > 0 && now.length > 0 && before.size + now.length > 2
    if (another || !oneMoved(old, kept)) {
      arrive(now)
      return this.settle()
    }
    const seen = (r: DOMRect) => r.bottom > 0 && r.top < window.innerHeight
    const places = kept.map((el) => [el, before.get(el)!, el.getBoundingClientRect()] as const)
    const gone = [...before].filter(([el, r]) => !el.isConnected && seen(r))
    arrive(now.filter((el) => !before.has(el)))
    for (const [el, from, to] of places) {
      const [x, y] = [from.left - box.left - (to.left - box2.left), from.top - box.top - (to.top - box2.top)]
      if ((Math.abs(x) > 0.5 || Math.abs(y) > 0.5) && (seen(from) || seen(to)))
        this.running.push(flow(el, { transform: `translate(${x}px, ${y}px)` }, { ease: EASE.move }))
    }
    if (gone.length > 0 && root.tagName !== 'TBODY') this.copies(root, box, gone)
    this.settle()
  }

  // At the end nothing is left over.
  private settle() {
    const mine = this.running
    void Promise.allSettled(mine.map((a) => a.finished)).then(() => this.running === mine && this.rest())
  }

  componentWillUnmount() {
    this.rest()
  }

  private rows() {
    return [...(this.root.current?.children ?? [])].filter(
      (el): el is HTMLElement => el instanceof HTMLElement && el !== this.layer,
    )
  }

  // What is gone, for the eye alone, over the place it had.
  private copies(root: HTMLElement, box: DOMRect, gone: [HTMLElement, DOMRect][]) {
    const layer = document.createElement(root.tagName === 'DIV' ? 'div' : 'li')
    layer.dataset.motionGhost = ''
    layer.setAttribute('inert', '')
    layer.setAttribute('aria-hidden', 'true')
    layer.style.cssText = 'position:absolute;inset:0;margin:0;padding:0;border:0;list-style:none;pointer-events:none'
    for (const [el, r] of gone) {
      const ghost = makeGhost(el)
      Object.assign(ghost.style, {
        position: 'absolute',
        boxSizing: 'border-box',
        margin: '0',
        // In a list that is scrolled the layer lies at its start, not at what is seen of it.
        left: `${r.left - box.left - root.clientLeft + root.scrollLeft}px`,
        top: `${r.top - box.top - root.clientTop + root.scrollTop}px`,
        width: `${r.width}px`,
        height: `${r.height}px`,
        opacity: '0',
      })
      layer.append(ghost)
      this.running.push(flow(ghost, [{ opacity: 1 }, { opacity: 0 }], { ms: MS.fast, ease: 'ease-out' }))
    }
    root.append(layer)
    this.layer = layer
  }

  private rest() {
    const was = this.running
    this.running = []
    for (const a of was) a.cancel()
    this.layer?.remove()
    this.layer = null
  }

  render() {
    const { as: As = 'ul', still: _still, on: _on, box: _box, className, ...props } = this.props
    void [_still, _on, _box]
    const Tag = As as 'div'
    return (
      <Tag
        ref={this.root as RefObject<HTMLDivElement>}
        {...props}
        className={cn(As === 'tbody' ? '' : 'relative', className)}
      />
    )
  }
}

// --- change in place ------------------------------------------

// A word, a heading or a view that becomes another where it stands: the new one fades in, without being made anew, and
// what is below it goes along with its height.
export class Swap extends Component<{ on: string; children: ReactNode; className?: string }> {
  private root = createRef<HTMLSpanElement>()

  getSnapshotBeforeUpdate(prev: { on: string }): Spot | null {
    const el = this.root.current
    return prev.on !== this.props.on && el && motionOk() ? spotOf(el) : null
  }

  componentDidUpdate(prev: { on: string }, _: unknown, was: Spot | null) {
    const el = this.root.current
    if (prev.on === this.props.on || !el || !motionOk() || sliding()) return
    flow(el, { opacity: 0 }, { ms: MS.fast, ease: 'ease-out' })
    if (was) follow(was)
  }

  render() {
    return (
      <span ref={this.root} className={cn('block', this.props.className)}>
        {this.props.children}
      </span>
    )
  }
}

// What stands while the view under it becomes one of another width (the name and the tools of a listing): when `on`
// changes, it goes from its old place at the side to its new one.
export class Sideways extends Component<{ on: string } & Omit<ComponentProps<'div'>, 'ref'>> {
  private root = createRef<HTMLDivElement>()
  private motion: Animation | null = null

  getSnapshotBeforeUpdate(prev: { on: string }): number | null {
    const el = this.root.current
    return prev.on !== this.props.on && el && motionOk() && !sliding() ? el.getBoundingClientRect().left : null
  }

  componentDidUpdate(_: unknown, __: unknown, was: number | null) {
    const el = this.root.current
    if (was === null || !el) return
    this.motion?.cancel()
    const more = was - el.getBoundingClientRect().left
    this.motion = Math.abs(more) > 0.5 ? flow(el, { transform: `translateX(${more}px)` }, { ease: EASE.move }) : null
  }

  render() {
    const { on: _on, ...props } = this.props
    void _on
    return <div ref={this.root} data-slot="sideways" {...props} />
  }
}

// --- between the app and the administration ------------------------------------------

// The longest the page that was left stays in full while the next one is not there.
const CROSS_HOLD_MS = 250

// Where focus is, when it is on something that is still there after a crossing: it stays.
function keepsFocus(root: HTMLElement): boolean {
  const at = document.activeElement
  if (!at || at === document.body || !at.isConnected) return false
  return root.contains(at) || at.closest('[role="dialog"]') !== null
}

// The one frame of the app and the administration (layout/AppShell). When `realm` changes (the app, the administration,
// an organization's console), a copy of the page that was left fades off the finished new one. Into the administration
// its page comes from the right and out of it goes back there; between two scopes, which are as deep, nothing travels.
// The app's page is never moved: it stands where it was left. On a phone it has no motion: the whole page slides, as every
// page does (layout/AppPages), and only the focus is looked after here.
export class Crossover extends Component<{
  realm: string
  root: HTMLElement | null
  main: HTMLElement | null
  children: ReactNode
}> {
  getSnapshotBeforeUpdate(prev: { realm: string }): { into: boolean; big: boolean; page?: boolean } | null {
    const { realm, root, main } = this.props
    if (prev.realm === realm || !root) return null
    if (window.matchMedia(PHONE).matches) return { into: false, big: false, page: true }
    // The sidebar's width is not animated through a crossing (motion.css).
    root.dataset.crossing = ''
    const out = realm === 'app'
    const leaving = (copy: HTMLElement) => {
      const left = copy.querySelector('[data-slot="sidebar-inset"]')
      if (out && left)
        flow(left, [{ transform: 'translateX(0)' }, { transform: `translateX(${SHIFT}px)` }], { ease: EASE.enter })
      // The administration's page arrives as the copy starts to go.
      if (prev.realm === 'app' && main?.isConnected) flow(main, { transform: `translateX(${SHIFT}px)` })
    }
    const copied = raisePageCover(root, CROSS_HOLD_MS, leaving, { by: this })
    return { into: prev.realm === 'app', big: !copied }
  }

  componentDidUpdate(_: unknown, __: unknown, crossed: { into: boolean; big: boolean; page?: boolean } | null) {
    const { root, main } = this.props
    if (!crossed || !root) return
    // In the first frame, so that the page's name is read and Tab goes on into it.
    if (!keepsFocus(root)) main?.focus({ preventScroll: true })
    if (crossed.page) return dropCover()
    if (crossed.big && main) {
      main.classList.add('pb-fade')
      main.addEventListener('animationend', () => main.classList.remove('pb-fade'), { once: true })
      if (crossed.into) flow(main, { transform: `translateX(${SHIFT}px)` })
    }
    liftCover()
    if (motionOk() && !crossed.big) settleFades([root])
    requestAnimationFrame(() => requestAnimationFrame(() => delete root.dataset.crossing))
  }

  // (Not the copy of a space that is left with its organization, which takes this frame down.)
  componentWillUnmount() {
    dropCover(this)
  }

  render() {
    return this.props.children
  }
}

// --- from one space to another ----------------------------------------------------------

const FRAME = '[data-slot="sidebar-wrapper"]'

// What of a page is under its bar: what stands from page to page stays out of it.
function underBar(el: Element): Element[] {
  if (el.hasAttribute('data-stands') || el.hasAttribute('hidden')) return []
  const open = getComputedStyle(el).display === 'contents' || el.querySelector('[data-stands]')
  return open ? [...el.children].flatMap(underBar) : [el]
}

// Spaces are level with each other, and their homes are alike in shape. So a copy of the page that was left, with the
// sidebar beside it, fades off the finished new one, and what is under the bar of the new one comes from a little below,
// so that a home much like the last one is seen to come. The bars stand still, the space's name changes in its place, and
// the ground is never bare. It stands
// around the organizations too (App), whose change takes the whole frame of the app down. `place` is the space whose
// page is on the screen: '' on the way to one, null for a page of none. A page that slides, or that was drawn by the
// browser or an app, has its motion already.
export class BetweenSpaces extends Component<{ place: string | null; children: ReactNode }> {
  getSnapshotBeforeUpdate(prev: { place: string | null }): boolean {
    const { place } = this.props
    if (prev.place === place || !prev.place || place === null) return false
    const frame = document.querySelector<HTMLElement>(FRAME)
    if (!frame || typing() || sliding() || drawnMove() || underPicture()) return false
    const asPage = window.matchMedia(PHONE).matches
    const time = asPage ? { ms: MS.page, ease: EASE.page } : {}
    const comes = () => {
      const main = document.querySelector(`${FRAME} main`)
      for (const el of main ? underBar(main) : []) flow(el, { transform: `translateY(${SHIFT}px)` }, time)
    }
    return raisePageCover(frame, place === '' ? HOLD_MS : CROSS_HOLD_MS, comes, { by: this, asPage })
  }

  componentDidUpdate(_: unknown, __: unknown, copied: boolean) {
    if (!copied) return
    liftCover()
    const frame = document.querySelector(FRAME)
    if (motionOk() && frame) settleFades([frame])
  }

  componentWillUnmount() {
    dropCover(this)
  }

  render() {
    return this.props.children
  }
}
