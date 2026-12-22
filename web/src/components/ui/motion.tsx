import {
  Children,
  Component,
  createRef,
  isValidElement,
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { cn } from 'cn'
import { arrive, usePlaceholder, Waiting } from '@/components/ui/arrive'
import { makeGhost, showSpinner, spinnerShown } from '@/components/ui/exitGhost'
import { EASE, flow, motionOk, MS, SHIFT, typing } from '@/lib/motion'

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
// when `on` changes, whether it was there already (from the cache) or not. Not when it is first drawn.
export function useOpening<T extends HTMLElement>(on: string) {
  const root = useRef<T>(null)
  const shown = useRef(on)
  useLayoutEffect(() => {
    if (shown.current === on) return
    shown.current = on
    if (root.current) arrive([...root.current.children])
  }, [on])
  return root
}

// --- open and close ---------------------------------------------------------------

const REVEAL = 'pb-reveal'

// Something that needs room of its own: a message, a section, a captcha. Opening pushes what is below it, closing lets
// it come back. While it closes it keeps its last content, for the eye only; closed, it is not in the page at all.
// `edge` is for what fills its parent from side to side, with nothing at its sides to spare (a banner).
// Its parent is best a flex column, whose gap opens and closes with it (a grid cannot give back a gap: there it cuts).
export class Reveal extends Component<
  { open: boolean; children: ReactNode; className?: string; edge?: boolean },
  { phase: 'open' | 'closing' | 'closed'; content: ReactNode }
> {
  state = { phase: 'closed' as 'open' | 'closing' | 'closed', content: null as ReactNode }
  private root = createRef<HTMLDivElement>()
  private motion: Animation | null = null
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
    const gap = parent.display.endsWith('flex') ? parseFloat(parent.rowGap) || 0 : 0
    const at = (open: number) => ({
      gridTemplateRows: `${open}fr`,
      opacity: `${open}`,
      marginTop: `${-gap * (1 - open)}px`,
    })
    // Shut is also its own style while it closes, so nothing shows between the end of the motion and its removal.
    Object.assign(el.style, to ? { gridTemplateRows: '', opacity: '', marginTop: '' } : at(0))
    if (!motionOk()) return
    this.span = [from, to]
    const m = flow(el, [at(from), at(to)], { ms: to ? MS.base : MS.fast, ease: EASE.move })
    m.id = REVEAL
    m.onfinish = () => {
      if (this.motion !== m) return
      this.motion = null
      if (this.state.phase === 'closing') this.setState({ phase: 'closed', content: null })
    }
    this.motion = m
  }

  componentWillUnmount() {
    this.motion?.cancel()
    this.motion = null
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
        <div className={cn('min-h-0 overflow-clip', !this.props.edge && '-m-1 p-1')}>{content}</div>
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
export class Steps extends Component<{ step?: string; depth?: number; join?: string } & ComponentProps<'div'>> {
  private root = createRef<HTMLDivElement>()
  private running: Animation[] = []
  private ghosts: HTMLElement | null = null
  private room: HTMLElement | null = null

  private get depth() {
    return this.props.depth ?? 0
  }

  componentDidMount() {
    const root = this.root.current
    const before = handover?.join === this.props.join ? handover : null
    if (before) handover = null
    // The same surface, taken out and put back (strict mode): it goes on with what it was doing.
    if (!root || before?.root === root || !motionOk()) return
    if (before && performance.now() - before.at < HANDOVER_MS) return this.play(before, 0)
    if (!this.props.join) return
    // The first of its kind: the frame and the mark stand, the rest arrives.
    for (const p of look(root, 0).parts)
      if (carryOf(p.node) !== 'mark')
        this.running.push(flow(p.node, { opacity: 0, transform: `translateY(${SHIFT}px)` }))
  }

  getSnapshotBeforeUpdate(prev: { step?: string; depth?: number }): Shot | null {
    if (prev.step === this.props.step || !this.root.current || !motionOk()) return null
    return look(this.root.current, prev.depth ?? 0)
  }

  componentDidUpdate(_: unknown, __: unknown, before: Shot | null) {
    if (before) this.play(before, Math.sign(this.depth - before.depth))
  }

  componentWillUnmount() {
    const root = this.root.current
    const { join } = this.props
    if (!root || !join || !motionOk()) return
    const shot = look(root, this.depth)
    // The page itself is let go: what is kept of it for a moment are copies, with nothing typed in them.
    handover = { ...shot, join, parts: shot.parts.map((p) => ({ ...p, node: makeGhost(p.node) })) }
  }

  private play(before: Shot, dir: number) {
    const root = this.root.current!
    this.rest()
    // What is still opening or closing inside is done at once, so that the new step is measured as it will be.
    for (const a of root.getAnimations?.({ subtree: true }) ?? []) if (a.id === REVEAL) a.finish()
    const after = look(root, this.depth)
    // The new step is shorter, and the page could not stay scrolled as far as it was.
    const pulled = before.scrolled.filter(
      ([el, top]) => el.scrollTop < top && el.scrollTop >= el.scrollHeight - el.clientHeight - 1,
    )
    const old = new Set(before.parts)
    const layer = document.createElement('div')
    layer.dataset.motionGhost = ''
    layer.setAttribute('inert', '')
    layer.setAttribute('aria-hidden', 'true')
    layer.style.cssText = 'position:absolute;inset:0;margin:0;pointer-events:none'
    const side = dir * SHIFT

    const leave = (p: Part, to: Keyframe, how: { ms: number; ease: string }) => {
      const ghost = makeGhost(p.node)
      showSpinner(ghost, p.spinner)
      Object.assign(ghost.style, p.ink, {
        position: 'absolute',
        boxSizing: 'border-box',
        margin: '0',
        inset: 'auto',
        left: `${p.box.x - root.clientLeft}px`,
        top: `${p.box.y - root.clientTop}px`,
        width: `${p.box.w}px`,
        height: `${p.box.h}px`,
        opacity: '0',
      })
      layer.append(ghost)
      return () =>
        this.running.push(
          flow(
            ghost,
            [
              { opacity: p.opacity, transform: 'none' },
              { opacity: 0, ...to },
            ],
            how,
          ),
        )
    }
    const starts: (() => void)[] = []

    for (const p of after.parts) {
      const same = before.parts.find((o) => o.node === p.node)
      const name = carryOf(p.node)
      const from = same ?? (name === undefined ? undefined : before.parts.find((o) => carryOf(o.node) === name))
      if (!from) {
        starts.push(() =>
          this.running.push(
            flow(p.node, { opacity: 0, transform: `translateX(${side}px)` }, { ms: MS.fast, delay: 75 }),
          ),
        )
        continue
      }
      old.delete(from)
      const [x, y] = [from.box.x - p.box.x, from.box.y - p.box.y]
      const moved = Math.abs(x) > 0.5 || Math.abs(y) > 0.5
      const faint = same !== undefined && from.opacity !== p.opacity
      if (moved || faint)
        starts.push(() =>
          this.running.push(
            flow(
              p.node,
              {
                ...(moved ? { transform: `translate(${x}px, ${y}px)` } : {}),
                ...(faint ? { opacity: from.opacity } : {}),
              },
              { ease: EASE.move },
            ),
          ),
        )
      // The one it was goes along and fades over it.
      if (!same && !makeGhost(from.node).isEqualNode(makeGhost(p.node)))
        starts.push(leave(from, { transform: `translate(${-x}px, ${-y}px)` }, { ms: MS.base, ease: EASE.move }))
    }
    // Still in the page, though cut up another way: it has not left.
    for (const p of old)
      if (!root.contains(p.node))
        starts.push(leave(p, { transform: `translateX(${-side}px)` }, { ms: MS.fast, ease: 'ease-out' }))

    if (layer.childElementCount) {
      root.append(layer)
      this.ghosts = layer
    }
    for (const start of starts) start()
    const more = before.height - after.height
    if (Math.abs(more) > 0.5) {
      // Only what is below is cut off: at the sides a focus ring may reach over the edge.
      root.style.overflowY = 'clip'
      const gap = parseFloat(getComputedStyle(root).rowGap) || 0
      const room = document.createElement('div')
      room.dataset.motionRoom = ''
      room.setAttribute('aria-hidden', 'true')
      room.style.cssText = `order:9999;pointer-events:none;margin-top:${-gap}px`
      root.append(room)
      this.room = room
      this.running.push(
        flow(room, [{ marginTop: `${more - gap}px` }, { marginTop: `${0 - gap}px` }], { ease: EASE.move }),
      )
    }
    // At its old height again, the page is scrolled as it was, and the browser takes that back as the height goes.
    for (const [el, top] of pulled) el.scrollTop = top
    // Scrolled for another reason (to the new field): the surface goes there from where it was.
    const jumped = before.root === root ? before.top - root.getBoundingClientRect().top : 0
    if (Math.abs(jumped) > 0.5)
      this.running.push(flow(root, { transform: `translateY(${jumped}px)` }, { ease: EASE.move }))
    const mine = this.running
    void Promise.allSettled(mine.map((a) => a.finished)).then(() => this.running === mine && this.rest())
  }

  // Everything in its final state, now.
  private rest() {
    const was = this.running
    this.running = []
    for (const a of was) a.cancel()
    this.ghosts?.remove()
    this.ghosts = null
    this.room?.remove()
    this.room = null
    if (this.root.current) this.root.current.style.overflowY = ''
  }

  render() {
    const { step: _step, depth: _depth, join: _join, className, ...props } = this.props
    void [_step, _depth, _join]
    return <div ref={this.root} {...props} className={cn('relative *:shrink-0', className)} />
  }
}

// --- rows -----------------------------------------------------------------------------

// Further than this the end of a list does not travel: what is below it is simply there.
const ROOM_MAX = 240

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

// A list whose rows come, go and change places while it is looked at: a new row fades in, one that is gone fades out
// where it was, and the others move to their new places. Each child is a row, with a key. Nothing is measured unless the
// keys change. A list that became another one (nothing in common, or sorted anew) fades in as a whole.
// Rows that follow the words of a search as they are typed stay still by themselves (lib/motion, `typing`); `still` is
// for another reason to, such as a hand that drags them.
export class Rows extends Component<
  { as?: 'ul' | 'ol' | 'div' | 'tbody'; still?: boolean } & Omit<ComponentProps<'div'>, 'ref'>
> {
  private root = createRef<HTMLElement>()
  private running: Animation[] = []
  private layer: HTMLElement | null = null

  private static keys(children: ReactNode) {
    const keys: (string | null)[] = []
    Children.forEach(children, (c) => void (isValidElement(c) && keys.push(c.key)))
    return keys.join('\n')
  }

  getSnapshotBeforeUpdate(prev: { children?: ReactNode }): Map<HTMLElement, DOMRect> | null {
    const root = this.root.current
    if (!root || this.props.still || prev.children === this.props.children) return null
    if (Rows.keys(prev.children) === Rows.keys(this.props.children)) return null
    if (typing() || !motionOk()) return null
    // Where they are now, halfway to a place if need be; the box as it will be left.
    const at = new Map(this.rows().map((el) => [el, el.getBoundingClientRect()]))
    this.rest()
    return at.set(root, root.getBoundingClientRect())
  }

  componentDidUpdate(_: unknown, __: unknown, before: Map<HTMLElement, DOMRect> | null) {
    const root = this.root.current
    if (!root || !before) return
    const box = before.get(root)!
    before.delete(root)
    const now = this.rows()
    const box2 = root.getBoundingClientRect()
    const kept = now.filter((el) => before.has(el))
    const old = [...before.keys()].filter((el) => el.isConnected)
    // With nothing left, what was there fades out; with other rows in its place, they fade in.
    const another = kept.length === 0 && before.size > 0 && now.length > 0
    if (another || !oneMoved(old, kept)) return arrive(now)
    const seen = (r: DOMRect) => r.bottom > 0 && r.top < window.innerHeight
    const places = kept.map((el) => [el, before.get(el)!, el.getBoundingClientRect()] as const)
    const gone = [...before].filter(([el, r]) => !el.isConnected && seen(r))
    arrive(now.filter((el) => !before.has(el)))
    for (const [el, from, to] of places) {
      const [x, y] = [from.left - box.left - (to.left - box2.left), from.top - box.top - (to.top - box2.top)]
      if ((Math.abs(x) > 0.5 || Math.abs(y) > 0.5) && (seen(from) || seen(to)))
        this.running.push(flow(el, { transform: `translate(${x}px, ${y}px)` }, { ease: EASE.move }))
    }
    // What is below the list goes along with its end. (The rows of a table have no margin: there it cuts.)
    const more = box.height - box2.height
    if (Math.abs(more) > 0.5 && Math.abs(more) <= ROOM_MAX && root.tagName !== 'TBODY') {
      const m = parseFloat(getComputedStyle(root).marginBottom) || 0
      this.running.push(
        flow(root, [{ marginBottom: `${m + more}px` }, { marginBottom: `${m}px` }], { ease: EASE.move }),
      )
    }
    if (gone.length > 0 && root.tagName !== 'TBODY') this.copies(root, box, gone)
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
        left: `${r.left - box.left - root.clientLeft}px`,
        top: `${r.top - box.top - root.clientTop}px`,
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
    const { as: As = 'ul', still: _still, className, ...props } = this.props
    void _still
    const Tag = As as 'div'
    return (
      <Tag
        ref={this.root as React.RefObject<HTMLDivElement>}
        {...props}
        className={cn(As === 'tbody' ? '' : 'relative', className)}
      />
    )
  }
}

// --- change in place ------------------------------------------

// A word, a heading or a view that becomes another where it stands: the new one fades in, without being made anew.
export function Swap({ on, children, className }: { on: string; children: ReactNode; className?: string }) {
  const root = useRef<HTMLSpanElement>(null)
  const shown = useRef(on)
  useLayoutEffect(() => {
    if (shown.current === on) return
    shown.current = on
    if (root.current && motionOk()) flow(root.current, { opacity: 0 }, { ms: MS.fast })
  }, [on])
  return (
    <span ref={root} className={cn('block', className)}>
      {children}
    </span>
  )
}
