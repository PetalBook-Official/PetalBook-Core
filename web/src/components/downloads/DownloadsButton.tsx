import { use, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, Check, Download, Pause } from 'lucide-react'
import { topBarButton } from '@/components/layout/topBarStyles'
import { BarRecount } from '@/components/layout/topBarFold'
import { Swap } from '@/components/ui/motion'
import { useDownloads, type Downloads } from '@/lib/downloads'
import { EASE, flow, motionOk, MS } from '@/lib/motion'
import { showDownloads } from '@/lib/shell'
import { t } from '@/i18n'

// The downloads of a shell that keeps them (apps.md §7.7), beside the bell: an icon with a ring for how far they are.
// The list, its files and their names are the shell's. It stays, a plain arrow, for as long as the list has anything;
// with the list empty there is no icon and no room for one. It never folds with the bar.

// The states that have something to say, with a ring and a mark of their own.
type UnderWay = Downloads & { state: Exclude<Downloads['state'], 'none' | 'idle'> }

const underWay = (d: Downloads): d is UnderWay => d.state !== 'none' && d.state !== 'idle'

const COLOR: Record<UnderWay['state'], string> = {
  active: 'stroke-brand',
  paused: 'stroke-muted-foreground',
  attention: 'stroke-destructive',
  done: 'stroke-success',
}

// Never 100 before it is there.
const percent = (progress: number) => Math.floor(progress * 100 + 1e-9)

function name({ state, progress }: Downloads): string {
  const names = t.nav.downloads
  if (state === 'paused') return names.paused
  if (state === 'attention') return names.attention
  if (state === 'done') return names.done
  if (state === 'idle') return names.idle
  return progress === null ? names.running : names.percent(percent(progress))
}

const RING = 'absolute inset-0 m-auto size-7!'
const ring = { 'aria-hidden': true, viewBox: '0 0 28 28', fill: 'none', strokeWidth: 2.5 } as const
const circle = {
  cx: 14,
  cy: 14,
  r: 12,
  transform: 'rotate(-90 14 14)',
  pathLength: 100,
  strokeLinecap: 'round',
} as const

// A part that turns while nobody knows how much there is to come, else a part as long as what is there. They are two
// elements, and one fades in for the other: a part that turned could only jump to where the other starts.
function Ring({ state, progress }: UnderWay) {
  const turns = state === 'active' && progress === null
  const part = state === 'done' ? 1 : (progress ?? 0)
  return (
    <>
      <svg {...ring} className={RING}>
        <circle cx="14" cy="14" r="12" className="stroke-border" />
      </svg>
      <Swap on={turns ? 'turns' : 'fills'} className="absolute inset-0">
        {turns ? (
          <svg key="turns" {...ring} className={`${RING} animate-spin`}>
            <circle
              {...circle}
              data-slot="downloads-ring"
              data-indeterminate
              strokeDasharray="25 75"
              // Standing still, a part of a ring would read as that much done: broken all the way round, it does not.
              className={`${COLOR[state]} motion-reduce:[stroke-dasharray:6.25_6.25]`}
            />
          </svg>
        ) : (
          <svg key="fills" {...ring} className={RING}>
            <circle
              {...circle}
              data-slot="downloads-ring"
              strokeDasharray="100 100"
              strokeDashoffset={Math.round((1 - part) * 1000) / 10}
              // An arc of no length would still show its round end.
              opacity={part > 0 ? 1 : 0}
              className={`transition-[stroke-dashoffset,stroke,opacity] duration-slow ease-move ${COLOR[state]}`}
            />
          </svg>
        )}
      </Swap>
    </>
  )
}

const BADGE =
  'absolute right-0 bottom-0 flex size-3.5 items-center justify-center rounded-full ring-2 ring-background text-background'

// What tells the states apart without their colors: two bars, an exclamation mark, a tick.
function Badge({ state }: { state: UnderWay['state'] }) {
  if (state === 'attention')
    return (
      <span data-mark="attention" className={`${BADGE} bg-destructive text-[0.625rem] leading-none font-bold`}>
        !
      </span>
    )
  if (state === 'done')
    return (
      <span data-mark="done" className={`${BADGE} bg-success`}>
        <Check className="size-2.5!" strokeWidth={4} />
      </span>
    )
  return null
}

function Mark({ state }: { state: Downloads['state'] }) {
  if (state === 'paused') return <Pause data-mark="paused" fill="currentColor" strokeWidth={1} className="size-3!" />
  if (state === 'active') return <Download className="size-3.5!" />
  // With no ring round it, it is as large as the bell.
  if (state === 'idle') return <Download className="size-[18px]! pointer-coarse:size-5!" />
  // Without its tray: the badge would leave a crumb of it.
  return <ArrowDown className="size-3.5!" />
}

export function DownloadsButton() {
  const now = useDownloads()
  const shown = now.state !== 'none'
  // What it showed last, which it keeps while it leaves.
  const [last, setLast] = useState(now)
  if (shown && last !== now) setLast(now)
  // The last ring and badge, which stay as they were, out of sight, once all has been looked at: they fade rather than
  // vanish. What is under way after that draws a new ring (`run`), which does not run back from the old one.
  const [ringed, setRinged] = useState({ of: underWay(now) ? now : null, run: 0 })
  if (underWay(now) && ringed.of !== now) setRinged({ of: now, run: ringed.run + (last.state === 'idle' ? 1 : 0) })
  const idle = last.state === 'idle'
  const [there, setThere] = useState(shown)
  if (shown && !there) setThere(true)
  if (!shown && there && !motionOk()) setThere(false)
  const room = useRef<HTMLDivElement>(null)
  // Drawn with the bar it is simply there: only a change that happens in front of the person moves.
  const was = useRef(shown)

  // The motion that runs, or the one that holds what has left shut until it is out of the page.
  const motion = useRef<Animation | null>(null)
  const recount = use(BarRecount)

  useLayoutEffect(() => {
    if (was.current === shown) return
    was.current = shown
    // Before anything is measured: its group, empty until now, is not laid out.
    recount()
    const own = room.current
    // With a ground of its own round it alone (a finger's bar, where no bell is), the ground comes and goes with it.
    const group = own?.parentElement
    const alone = group?.matches('[data-slot="bar-group"]') && group.childElementCount === 1
    const el = alone && getComputedStyle(group!).display !== 'contents' ? group! : own
    // Turned round halfway, it goes on from where it is.
    const { width, marginRight, opacity } = el && motion.current ? getComputedStyle(el) : ({} as CSSStyleDeclaration)
    motion.current?.cancel()
    motion.current = null
    if (!el) return
    el.style.overflow = ''
    if (!motionOk()) return
    // The room opens and closes with it, and the gap to what is beside it, if anything is. Both ends are lengths: a width
    // does not run to `auto`.
    let bar = el.parentElement!
    let beside = bar.childElementCount > 1
    // To a mouse the group it shares with the bell has no box: the bar's own row is what has the gaps.
    if (getComputedStyle(bar).display === 'contents') {
      bar = bar.parentElement!
      beside ||= bar.childElementCount > 1
    }
    const gap = beside ? parseFloat(getComputedStyle(bar).columnGap) || 0 : 0
    const open = { width: `${el.offsetWidth}px`, marginRight: '0px', opacity: '1' }
    const closed = { width: '0px', marginRight: `${-gap}px`, opacity: '0' }
    const from = width === undefined ? (shown ? closed : open) : { width, marginRight, opacity }
    el.style.overflow = 'clip'
    const m = flow(el, [from, shown ? open : closed], { ms: MS.base, ease: EASE.move, keep: !shown })
    motion.current = m
    m.onfinish = () => {
      if (motion.current !== m) return
      el.style.overflow = ''
      if (shown) motion.current = null
      else setThere(false)
    }
  }, [shown, recount])
  // Out of the page: a group it leaves empty is not laid out again, and is not held shut.
  const left = useRef(there)
  useLayoutEffect(() => {
    if (left.current === there) return
    left.current = there
    if (there) return
    motion.current?.cancel()
    motion.current = null
    recount()
  }, [there, recount])
  useLayoutEffect(
    () => () => {
      motion.current?.cancel()
      motion.current = null
    },
    [],
  )

  if (!there) return null
  const label = name(last)
  return (
    <div
      ref={room}
      data-slot="downloads-room"
      data-stands="all"
      inert={!shown}
      aria-hidden={!shown || undefined}
      className="flex shrink-0"
    >
      <button
        type="button"
        data-slot="downloads"
        data-state={last.state}
        aria-label={label}
        title={label}
        className={topBarButton}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          showDownloads({
            x: Math.round(box.x),
            y: Math.round(box.y),
            width: Math.round(box.width),
            height: Math.round(box.height),
          })
        }}
      >
        <Swap on={last.state} className="absolute inset-0 flex items-center justify-center">
          <Mark state={last.state} />
        </Swap>
        {/* There even while empty, so that the first ring fades in too. */}
        <span
          data-slot="downloads-under-way"
          className={`absolute inset-0 transition-opacity duration-base motion-reduce:transition-none ${
            idle ? 'opacity-0 [&_.animate-spin]:[animation-play-state:paused]' : ''
          }`}
        >
          {ringed.of && (
            <>
              <Ring key={ringed.run} {...ringed.of} />
              <Swap on={ringed.of.state} className="absolute inset-0">
                <Badge state={ringed.of.state} />
              </Swap>
            </>
          )}
        </span>
      </button>
    </div>
  )
}
