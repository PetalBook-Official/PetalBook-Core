import { useLayoutEffect, useRef, useState } from 'react'
import { Check, Download, Pause } from 'lucide-react'
import { topBarButton } from '@/components/layout/topBarStyles'
import { Swap } from '@/components/ui/motion'
import { useDownloads, type Downloads } from '@/lib/downloads'
import { EASE, flow, motionOk, MS } from '@/lib/motion'
import { showDownloads } from '@/lib/shell'
import { t } from '@/i18n'

// The downloads of a shell that keeps them (apps.md §7.7), beside the bell: an icon with a ring for how far they are.
// The list, its files and their names are the shell's. With nothing to show there is no icon and no room for one. It
// never folds with the bar.

const COLOR: Record<Downloads['state'], string> = {
  none: 'stroke-brand',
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
  return progress === null ? names.running : names.percent(percent(progress))
}

function Ring({ state, progress }: Downloads) {
  const unknown = state === 'active' && progress === null
  const part = state === 'done' ? 1 : (progress ?? 0)
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 28 28"
      fill="none"
      strokeWidth="2.5"
      className={`absolute inset-0 m-auto size-7! ${unknown ? 'animate-spin' : ''}`}
    >
      <circle cx="14" cy="14" r="12" className="stroke-border" />
      <circle
        data-slot="downloads-ring"
        data-indeterminate={unknown || undefined}
        cx="14"
        cy="14"
        r="12"
        transform="rotate(-90 14 14)"
        pathLength="100"
        strokeDasharray={unknown ? '25 75' : '100 100'}
        strokeDashoffset={unknown ? 0 : Math.round((1 - part) * 1000) / 10}
        strokeLinecap="round"
        // An arc of no length would still show its round end.
        opacity={unknown || part > 0 ? 1 : 0}
        // Standing still, a part of a ring would read as that much done: broken all the way round, it does not.
        className={`transition-[stroke-dasharray,stroke-dashoffset,stroke,opacity] duration-slow ${COLOR[state]} ${unknown ? 'motion-reduce:[stroke-dasharray:6.25_6.25]' : ''}`}
      />
    </svg>
  )
}

const BADGE =
  'absolute right-0 bottom-0 flex size-3.5 items-center justify-center rounded-full ring-2 ring-background text-background'

// What tells the states apart without their colors: two bars, an exclamation mark, a tick.
function Mark({ state }: { state: Downloads['state'] }) {
  if (state === 'paused') return <Pause data-mark="paused" className="size-3!" />
  return (
    <>
      <Download className="size-3.5!" />
      {state === 'attention' && (
        <span data-mark="attention" className={`${BADGE} bg-destructive text-[0.625rem] leading-none font-bold`}>
          !
        </span>
      )}
      {state === 'done' && (
        <span data-mark="done" className={`${BADGE} bg-success`}>
          <Check className="size-2.5!" strokeWidth={4} />
        </span>
      )}
    </>
  )
}

export function DownloadsButton() {
  const now = useDownloads()
  const shown = now.state !== 'none'
  // What it showed last, which it keeps while it leaves.
  const [last, setLast] = useState(now)
  if (shown && last !== now) setLast(now)
  const [there, setThere] = useState(shown)
  if (shown && !there) setThere(true)
  if (!shown && there && !motionOk()) setThere(false)
  const room = useRef<HTMLDivElement>(null)
  // Drawn with the bar it is simply there: only a change that happens in front of the person moves.
  const was = useRef(shown)

  useLayoutEffect(() => {
    if (was.current === shown) return
    was.current = shown
    const el = room.current
    if (!el || !motionOk()) return
    // The room opens and closes with it, and the gap to what is beside it.
    const gap = parseFloat(getComputedStyle(el.parentElement!).columnGap) || 0
    const closed = { width: '0px', marginRight: `${-gap}px`, opacity: '0' }
    el.style.overflow = 'clip'
    const m = flow(el, shown ? [closed, {}] : [{}, closed], { ms: MS.base, ease: EASE.move, keep: !shown })
    m.onfinish = () => {
      el.style.overflow = ''
      if (!shown) setThere(false)
    }
    return () => {
      m.cancel()
      el.style.overflow = ''
    }
  }, [shown])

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
        <Ring {...last} />
        <Swap on={last.state} className="absolute inset-0 flex items-center justify-center">
          <Mark state={last.state} />
        </Swap>
      </button>
    </div>
  )
}
