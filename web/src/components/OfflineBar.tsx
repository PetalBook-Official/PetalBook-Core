// The row above the app while PetalBook cannot be reached (docs/design/connection.md, "What is said"): the announcement
// bar's, on a gray of its own. It comes and goes by itself (lib/offlineBar), under any other row that is there. To a
// screen reader the state is told by the label's region (components/ConnectionLabel) alone.
import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { CircleCheck, CloudOff, RotateCw } from 'lucide-react'
import { connection } from '@/api/exchange'
import { HAIR_LINE, ON_PALE } from '@/components/announcements/levels'
import { RowButton, TopRow } from '@/components/layout/TopRow'
import { lineStays, useTopRow } from '@/components/layout/topRowMotion'
import { sliding } from '@/components/ui/slide'
import { anyStuck } from '@/editor/saveController'
import { allGoByThemselves, onUnsent } from '@/editor/unsentTexts'
import { useKeyboardOpen } from '@/hooks/use-keyboard-open'
import { useSystemOffline } from '@/hooks/use-system-offline'
import { tcn } from '@/i18n/connection'
import { typing } from '@/lib/motion'
import { tryAgain, useTrying } from '@/lib/tryAgain'
import { cn } from '@/lib/utils'
import { useOfflineBar, type Told } from '@/lib/offlineBar'
import { underPicture } from '@/lib/pageBack'

const LOOK = {
  ...ON_PALE,
  bar: `bg-[#e4e5e7] text-[#33363b] dark:bg-[#34363a] dark:text-[#d9dbdf] ${HAIR_LINE}`,
}

// In a lower row (under another one, and on a phone on its side) the button is lower too: 8 px above and below it, or 6.
const LOW = 'min-h-7! px-3'
const LOW_WINDOW = '[@media(height<500px)]:min-h-7!'

// How often it is looked whether what held the row back is over.
const LOOK_MS = 150

// Whether the row is to be there, once the page may move: not while one page slides over another, nor while somebody types
// a line that could not be held where it is. That the connection is back is said only where it was said that there is none.
function useOnceStill(told: Told, atOnce: boolean, bar: RefObject<HTMLElement | null>): boolean {
  const [now, setNow] = useState(false)
  const want = told === 'away' || (told === 'back' && now)
  useEffect(() => {
    if (want === now) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const look = () => {
      if (atOnce || !(sliding() || underPicture() || (typing() && !lineStays(want, bar.current)))) setNow(want)
      else timer = setTimeout(look, LOOK_MS)
    }
    look()
    return () => clearTimeout(timer)
  }, [want, now, atOnce, bar])
  return now
}

// Whether another row above the app has the window's top.
const OTHERS = ['data-view-as', 'data-scoped', 'data-announcing']
const isUnder = () => OTHERS.some((a) => document.documentElement.hasAttribute(a))
function watchOthers(fn: () => void) {
  const marks = new MutationObserver(fn)
  marks.observe(document.documentElement, { attributes: true, attributeFilter: OTHERS })
  return () => marks.disconnect()
}

// What is on this device goes by itself, all of it: only then is that said.
const isKept = () => allGoByThemselves() && !anyStuck()

export function OfflineBar() {
  const { told, here } = useOfflineBar()
  // A keyboard on the screen leaves no room for it, and the page is laid out for that: it comes when the keyboard goes.
  const keyboard = useKeyboardOpen()
  const el = useRef<HTMLDivElement>(null)
  const want = useOnceStill(here && !keyboard ? told : null, keyboard, el)
  const drawn = useTopRow('data-offline', el, want, keyboard)

  const under = useSyncExternalStore(watchOthers, isUnder)
  const cause = useSyncExternalStore(connection.subscribe, connection.cause)
  const noNetwork = useSystemOffline()
  const goes = useSyncExternalStore(onUnsent, isKept)
  const trying = useTrying()

  // What it said last holds while it goes; and until the label says otherwise nothing is back.
  const saying = {
    back: told === 'back',
    kept: goes,
    reason: cause === 'none' ? (noNetwork ? tcn.bar.reason.offline : '') : cause ? tcn.bar.reason[cause] : '',
  }
  const [last, setLast] = useState(saying)
  // (Back, but not said yet: the reason and the promise stay as they were.)
  const next = told === 'back' ? saying : told === 'away' && cause !== null ? saying : last
  if (next.back !== last.back || next.kept !== last.kept || next.reason !== last.reason) setLast(next)
  if (!drawn) return null

  const away = trying === null ? tcn.label.away : tcn.bar[trying]
  // Under another row there is one line: what is written comes before the reason, which a narrow window has no room for.
  // Alone, a narrow window has two.
  const { reason } = next
  const kept = next.kept && (under ? tcn.bar.keptBrief : tcn.bar.kept)
  const rest = reason && kept && !under ? tcn.whole(reason, kept) : kept || reason
  const wide = rest ? tcn.whole(away, rest) : away
  const more = next.kept ? (under ? tcn.bar.keptShort : tcn.bar.keptBrief) : under ? '' : reason
  const narrow = more ? tcn.whole(away, more) : away
  const busy = trying === 'trying'
  const Icon = next.back ? CircleCheck : busy ? RotateCw : CloudOff
  return (
    <TopRow
      elRef={el}
      look={LOOK}
      height="--offline-text"
      on={next.back ? 'back' : (trying ?? 'away')}
      leaving={!want}
      under={under}
      aria-label={tcn.bar.region}
      data-slot="offline-bar"
      data-told={next.back ? 'back' : 'away'}
      lead={
        <Icon
          className={cn('size-4 shrink-0', busy && !next.back && 'animate-spin motion-reduce:animate-none')}
          aria-hidden="true"
        />
      }
      text={
        next.back ? (
          tcn.bar.back
        ) : (
          <>
            <span className="max-md:hidden">{wide}</span>
            <span className="md:hidden">{narrow}</span>
          </>
        )
      }
      actions={
        !next.back && (
          <RowButton
            icon={RotateCw}
            label={tcn.tryAgain}
            // The icon before the words turns, and the words say it.
            disabled={busy}
            focusableWhenDisabled
            onClick={() => void tryAgain()}
            className={cn(LOOK.button, under ? LOW : LOW_WINDOW, busy && 'opacity-50')}
          />
        )
      }
    />
  )
}
