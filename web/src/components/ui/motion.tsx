import { Component, createRef, useLayoutEffect, useRef, type ComponentProps, type ReactNode } from 'react'
import { cn } from 'cn'
import { dropCover, liftCover, raisePageCover } from '@/components/ui/cover'
import { makeGhost, showSpinner, spinnerShown } from '@/components/ui/exitGhost'
import { EASE, flow, motionOk, MS, SHIFT } from '@/lib/motion'

// The shared pieces of the app's motion (docs/design/motion.md). In every one of them React puts the finished page in
// place first, and the motion is a layer over it: focus, values and what a screen reader finds are right in the first
// frame, nothing waits for a motion to end, and without motion the page is the same.

// --- open and close ---------------------------------------------------------------

const REVEAL = 'pb-reveal'

// Something that needs room of its own: a message, a section, a captcha. Opening pushes what is below it, closing lets
// it come back. While it closes it keeps its last content, for the eye only; closed, it is not in the page at all.
// Its parent is best a flex column, whose gap opens and closes with it (a grid cannot give back a gap: there it cuts).
export class Reveal extends Component<
  { open: boolean; children: ReactNode; className?: string },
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
        <div className="-m-1 min-h-0 overflow-clip p-1">{content}</div>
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
// The app's page is never moved: it stands where it was left.
export class Crossover extends Component<{
  realm: string
  root: HTMLElement | null
  main: HTMLElement | null
  children: ReactNode
}> {
  getSnapshotBeforeUpdate(prev: { realm: string }): { into: boolean; big: boolean } | null {
    const { realm, root, main } = this.props
    if (prev.realm === realm || !root) return null
    // The sidebar's width is not animated through a crossing (motion.css).
    root.dataset.crossing = ''
    const out = realm === 'app'
    const copied = raisePageCover(root, CROSS_HOLD_MS, (copy) => {
      const left = copy.querySelector('[data-slot="sidebar-inset"]')
      if (out && left)
        flow(left, [{ transform: 'translateX(0)' }, { transform: `translateX(${SHIFT}px)` }], { ease: EASE.enter })
      // The administration's page arrives as the copy starts to go.
      if (prev.realm === 'app' && main?.isConnected) flow(main, { transform: `translateX(${SHIFT}px)` })
    })
    return { into: prev.realm === 'app', big: !copied }
  }

  componentDidUpdate(_: unknown, __: unknown, crossed: { into: boolean; big: boolean } | null) {
    const { root, main } = this.props
    if (!crossed || !root) return
    // In the first frame, so that the page's name is read and Tab goes on into it.
    if (!keepsFocus(root)) main?.focus({ preventScroll: true })
    if (crossed.big && main) {
      main.classList.add('pb-fade')
      main.addEventListener('animationend', () => main.classList.remove('pb-fade'), { once: true })
      if (crossed.into) flow(main, { transform: `translateX(${SHIFT}px)` })
    }
    liftCover()
    requestAnimationFrame(() => requestAnimationFrame(() => delete root.dataset.crossing))
  }

  componentWillUnmount() {
    dropCover()
  }

  render() {
    return this.props.children
  }
}
