// The row above the app while PetalBook cannot be reached (docs/design/connection.md, "What is said"): the announcement
// bar's, on a gray of its own. It comes and goes by itself (lib/offlineBar), under any other row that is there. To a
// screen reader the state is told by the label's region (components/ConnectionLabel) alone. In the same row the app says that
// its own engine stays stopped, in the words of this computer's pages, and starts it again; and that this version of it is
// too old for the server (lib/appTooOld); and, when there is nothing of that, that the page that is open was made by a newer
// version and is only read (lib/newerPage), and gives the person's own unsaved text to copy.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { Check, CircleArrowUp, CircleCheck, CloudOff, Copy, ExternalLink, Lock, RotateCw } from 'lucide-react'
import { toast } from 'sonner'
import { connection } from '@/api/exchange'
import { HAIR_LINE, ON_PALE } from '@/components/announcements/levels'
import { RowButton, TopRow } from '@/components/layout/TopRow'
import { lineStays, useTopRow } from '@/components/layout/topRowMotion'
import { sliding } from '@/components/ui/slide'
import { anyStuck } from '@/editor/saveController'
import { allGoByThemselves, onUnsent } from '@/editor/unsentTexts'
import { useKeyboardOpen } from '@/hooks/use-keyboard-open'
import { useSystemOffline } from '@/hooks/use-system-offline'
import { tcn, tcnHere } from '@/i18n/connection'
import { tup } from '@/i18n/update'
import { checkForUpdate } from '@/lib/appUpdate'
import { typing } from '@/lib/motion'
import { doneWithText, newerPage } from '@/lib/newerPage'
import { canUpdate, newerTextWords, newerWords } from '@/lib/newerWords'
import { hasUpdates, opensStore, openStore, restartsEngine } from '@/lib/shell'
import { tryAgain, tryEngine, useTrying, useTryingEngine } from '@/lib/tryAgain'
import { cn } from '@/lib/utils'
import { useOfflineBar, type Told } from '@/lib/offlineBar'
import { underPicture } from '@/lib/pageBack'

const LOOK = {
  ...ON_PALE,
  bar: `bg-[#e4e5e7] text-[#33363b] dark:bg-[#34363a] dark:text-[#d9dbdf] ${HAIR_LINE}`,
}
// Connected again: green, until it goes. (The row's own colors change in a moment, layout/TopRow.)
const BACK = { ...LOOK, bar: `bg-[#d8f0de] text-[#1b5130] dark:bg-[#17392a] dark:text-[#a3dfb9] ${HAIR_LINE}` }

// In a lower row (under another one, and on a phone on its side) the button is lower too: 8 px above and below it, or 6.
const LOW = 'min-h-7! px-3'
const LOW_WINDOW = '[@media(height<500px)]:min-h-7!'

// How often it is looked whether what held the row back is over.
const LOOK_MS = 150

// Whether the row is to be there, once the page may move: not while one page slides over another, nor while somebody types
// a line that could not be held where it is. That the connection is back is said only where it was said that there is none.
// `placed`: it came or went in the step that drew the page, which has its place from the start.
function useOnceStill(told: Told, atOnce: boolean, bar: RefObject<HTMLElement | null>) {
  const [{ now, placed }, setNow] = useState({ now: false, placed: false })
  const want = told === 'away' || (told === 'back' && now)
  // (Before anything is drawn: see `placed`.)
  useLayoutEffect(() => {
    if (want === now) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const look = () => {
      if (atOnce || !(sliding() || underPicture() || (typing() && !lineStays(want, bar.current))))
        setNow({ now: want, placed: newerPage.withPage() })
      else timer = setTimeout(look, LOOK_MS)
    }
    look()
    return () => clearTimeout(timer)
  }, [want, now, atOnce, bar])
  return { want: now, placed }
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

const COPIED_MS = 1500

// Copies what could not be saved. Where the app can be updated the row then leads there; otherwise it can be copied again.
function CopyKept({ text, low }: { text: () => string; low: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => (canUpdate() ? doneWithText(text) : setCopied(false)), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied, text])
  return (
    <RowButton
      icon={copied ? Check : Copy}
      label={copied ? tcn.newer.copied : tcn.newer.copy}
      onClick={() =>
        void Promise.resolve(navigator.clipboard?.writeText(text()) ?? Promise.reject(new Error('no clipboard'))).then(
          () => setCopied(true),
          () => toast.error(tcn.newer.copyFailed, { id: 'copy-kept' }),
        )
      }
      className={cn(LOOK.button, low)}
    />
  )
}

export function OfflineBar({ onUpdate }: { onUpdate?: () => void }) {
  const { told, here, engine, old, newer, text } = useOfflineBar()
  // A keyboard on the screen leaves no room for it, and the page is laid out for that: it comes when the keyboard goes.
  const keyboard = useKeyboardOpen()
  const el = useRef<HTMLDivElement>(null)
  const { want, placed } = useOnceStill(here && !keyboard ? told : null, keyboard, el)
  const drawn = useTopRow('data-offline', el, want, keyboard, placed)

  const under = useSyncExternalStore(watchOthers, isUnder)
  const cause = useSyncExternalStore(connection.subscribe, connection.cause)
  const noNetwork = useSystemOffline()
  const goes = useSyncExternalStore(onUnsent, isKept)
  const [ofServer, ofEngine] = [useTrying(), useTryingEngine()]

  // What it said last holds while it goes; and until the label says otherwise nothing is back.
  const saying = {
    engine,
    old,
    newer,
    text,
    back: told === 'back',
    kept: goes,
    reason:
      engine || old || newer
        ? ''
        : cause === 'none'
          ? noNetwork
            ? tcn.bar.reason.offline
            : ''
          : cause
            ? tcn.bar.reason[cause]
            : '',
  }
  const [last, setLast] = useState(saying)
  // (Back, but not said yet: the reason and the promise stay as they were.)
  const next = told === 'back' ? saying : told === 'away' && (engine || old || newer || cause !== null) ? saying : last
  if (
    next.engine !== last.engine ||
    next.old !== last.old ||
    next.newer !== last.newer ||
    next.text !== last.text ||
    next.back !== last.back ||
    next.kept !== last.kept ||
    next.reason !== last.reason
  )
    setLast(next)
  if (!drawn) return null

  const words = next.engine ? tcnHere : tcn
  const trying = next.old || next.newer ? null : next.engine ? ofEngine : ofServer
  const away = next.old
    ? next.old === 'interface'
      ? tcn.old.interface.title
      : tcn.old.title
    : trying === null
      ? words.label.away
      : words.bar[trying]
  const promise = next.old ? tcn.old : words.bar
  // Under another row there is one line: what is written comes before the reason, which a narrow window has no room for.
  // Alone, a narrow window has two.
  const { reason } = next
  const kept = next.kept && (under ? promise.keptBrief : promise.kept)
  const rest = reason && kept && !under ? tcn.whole(reason, kept) : kept || reason
  const made = next.newer ? (next.text ? newerTextWords() : newerWords()) : null
  const wide = made ? (under ? made.narrow : made.wide) : rest ? tcn.whole(away, rest) : away
  const more = next.kept ? (under ? promise.keptShort : promise.keptBrief) : under ? '' : reason
  const narrow = made ? (under ? made.short : made.narrow) : more ? tcn.whole(away, more) : away
  const busy = trying === 'trying'
  const Icon = next.back ? CircleCheck : next.old ? CircleArrowUp : made ? Lock : busy ? RotateCw : CloudOff
  return (
    <TopRow
      elRef={el}
      look={next.back ? BACK : LOOK}
      height="--offline-text"
      on={
        next.old
          ? 'old'
          : made
            ? next.text
              ? 'newer text'
              : 'newer'
            : `${next.engine ? 'engine ' : ''}${next.back ? 'back' : (trying ?? 'away')}`
      }
      leaving={!want}
      under={under}
      aria-label={words.bar.region}
      data-slot="offline-bar"
      data-told={next.old ? 'old' : made ? 'newer' : next.back ? 'back' : 'away'}
      lead={
        <Icon
          className={cn('size-4 shrink-0', busy && !next.back && 'animate-spin motion-reduce:animate-none')}
          aria-hidden="true"
        />
      }
      text={
        next.back ? (
          words.bar.back
        ) : (
          <>
            <span className="max-md:hidden">{wide}</span>
            <span className="md:hidden">{narrow}</span>
          </>
        )
      }
      actions={
        next.old === 'interface' ? null : next.text ? (
          <CopyKept text={next.text} low={under ? LOW : LOW_WINDOW} />
        ) : next.old || made ? (
          // A desktop app updates itself; a phone's comes from its store, which the app opens.
          hasUpdates() && onUpdate ? (
            <RowButton
              icon={RotateCw}
              label={tup.check}
              onClick={() => {
                onUpdate()
                void checkForUpdate()
              }}
              className={cn(LOOK.button, under ? LOW : LOW_WINDOW)}
            />
          ) : (
            next.old !== 'unknown' &&
            opensStore() && (
              <RowButton
                icon={ExternalLink}
                label={tcn.old.update}
                onClick={() =>
                  void openStore().then((opened) => {
                    if (!opened) toast.error(tcn.old.updateFailed, { id: 'update-store' })
                  })
                }
                className={cn(LOOK.button, under ? LOW : LOW_WINDOW)}
              />
            )
          )
        ) : (
          !next.back &&
          (!next.engine || restartsEngine()) && (
            <RowButton
              icon={RotateCw}
              label={next.engine ? words.restart : words.tryAgain}
              // The icon before the words turns, and the words say it.
              disabled={busy}
              focusableWhenDisabled
              onClick={() => void (next.engine ? tryEngine() : tryAgain())}
              className={cn(LOOK.button, under ? LOW : LOW_WINDOW, busy && 'opacity-50')}
            />
          )
        )
      }
    />
  )
}
