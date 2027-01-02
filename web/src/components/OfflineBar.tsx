// The notice while PetalBook cannot be reached (docs/design/connection.md, "What is said"). It comes and goes by itself
// (lib/offlineBar). To a screen reader the state is told by the label's region (components/ConnectionLabel) alone. In the
// same notice the app says that its own engine stays stopped, in the words of this computer's pages, and starts it again;
// and that this version of it is too old for the server (lib/appTooOld); and, when there is nothing of that, that the page
// that is open was made by a newer version and is only read (lib/newerPage), and gives the person's own unsaved text to
// copy.
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { CircleArrowUp, CircleCheck, CloudOff, Lock, RotateCw } from 'lucide-react'
import { toast } from 'sonner'
import { connection } from '@/api/exchange'
import { Notice } from '@/components/layout/Notice'
import { lineStays } from '@/components/layout/topRowMotion'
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
import type { NoticeAction } from '@/lib/notices'
import { cn } from '@/lib/utils'
import { useOfflineBar, type Told } from '@/lib/offlineBar'
import { underPicture } from '@/lib/pageBack'

// How often it is looked whether what held the row back is over.
const LOOK_MS = 150

// Whether the notice is to be there, once the page may move: not while one page slides over another, nor while somebody types
// a line that could not be held where it is. That the connection is back is said only where it was said that there is none.
// `placed`: it came or went in the step that drew the page, which has its place from the start.
function useOnceStill(told: Told, atOnce: boolean) {
  const [{ now, placed }, setNow] = useState({ now: false, placed: false })
  const want = told === 'away' || (told === 'back' && now)
  // (Before anything is drawn: see `placed`.)
  useLayoutEffect(() => {
    if (want === now) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const look = () => {
      if (atOnce || !(sliding() || underPicture() || (typing() && !lineStays(want))))
        setNow({ now: want, placed: newerPage.withPage() })
      else timer = setTimeout(look, LOOK_MS)
    }
    look()
    return () => clearTimeout(timer)
  }, [want, now, atOnce])
  return { want: now, placed }
}

// What is on this device goes by itself, all of it: only then is that said.
const isKept = () => allGoByThemselves() && !anyStuck()

const COPIED_MS = 1500

// Copies what could not be saved. Where the app can be updated the notice then leads there; otherwise it can be copied
// again.
function useCopyKept(text: (() => string) | null): NoticeAction | null {
  // (Which text was copied: another one is not.)
  const [copiedText, setCopied] = useState<(() => string) | null>(null)
  const copied = !!text && copiedText === text
  useEffect(() => {
    if (!copied || !text) return
    const timer = setTimeout(() => (canUpdate() ? doneWithText(text) : setCopied(null)), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied, text])
  if (!text) return null
  return {
    label: copied ? tcn.newer.copied : tcn.newer.copy,
    onClick: () =>
      void Promise.resolve(navigator.clipboard?.writeText(text()) ?? Promise.reject(new Error('no clipboard'))).then(
        () => setCopied(() => text),
        () => toast.error(tcn.newer.copyFailed, { id: 'copy-kept' }),
      ),
  }
}

export function OfflineBar({ onUpdate }: { onUpdate?: () => void }) {
  const { told, here, engine, old, newer, text } = useOfflineBar()
  // A keyboard on the screen leaves no room for it, and the page is laid out for that: it comes when the keyboard goes.
  const keyboard = useKeyboardOpen()
  const { want, placed } = useOnceStill(here && !keyboard ? told : null, keyboard)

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
  const copy = useCopyKept(next.text)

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
  const { reason } = next
  const kept = next.kept && promise.kept
  const rest = reason && kept ? tcn.whole(reason, kept) : kept || reason
  const made = next.newer ? (next.text ? newerTextWords() : newerWords()) : null
  const wide = made ? made.wide : rest ? tcn.whole(away, rest) : away
  const more = next.kept ? promise.keptBrief : reason
  const narrow = made ? made.narrow : more ? tcn.whole(away, more) : away
  const busy = trying === 'trying'
  const Icon = next.back ? CircleCheck : next.old ? CircleArrowUp : made ? Lock : busy ? RotateCw : CloudOff

  // A desktop app updates itself; a phone's comes from its store, which the app opens.
  const update = (): NoticeAction | null => {
    if (hasUpdates() && onUpdate)
      return {
        label: tup.check,
        onClick: () => {
          onUpdate()
          void checkForUpdate()
        },
      }
    if (next.old === 'unknown' || !opensStore()) return null
    return {
      label: tcn.old.update,
      onClick: () =>
        void openStore().then((opened) => {
          if (!opened) toast.error(tcn.old.updateFailed, { id: 'update-store' })
        }),
    }
  }
  const action =
    next.old === 'interface'
      ? null
      : (copy ??
        (next.old || made
          ? update()
          : !next.back && (!next.engine || restartsEngine())
            ? {
                label: next.engine ? words.restart : words.tryAgain,
                // The icon before the words turns, and the words say it.
                disabled: busy,
                onClick: () => void (next.engine ? tryEngine() : tryAgain()),
              }
            : null))
  return (
    <Notice
      open={want}
      placed={placed}
      atOnce={keyboard}
      kind="offline"
      tone={next.back ? 'back' : 'quiet'}
      on={
        next.old
          ? 'old'
          : made
            ? next.text
              ? 'newer text'
              : 'newer'
            : `${next.engine ? 'engine ' : ''}${next.back ? 'back' : (trying ?? 'away')}`
      }
      role="region"
      label={words.bar.region}
      slot="offline-bar"
      data={{ 'data-told': next.old ? 'old' : made ? 'newer' : next.back ? 'back' : 'away' }}
      icon={<Icon className={cn(busy && !next.back && 'animate-spin motion-reduce:animate-none')} />}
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
      actions={action ? [action] : []}
    />
  )
}
