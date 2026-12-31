import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
  type PointerEvent,
} from 'react'
import {
  CloudAlert,
  CloudCheck,
  CloudOff,
  CloudUpload,
  LaptopMinimal,
  LaptopMinimalCheck,
  TriangleAlert,
  UserRoundPen,
} from 'lucide-react'
import { ApiError } from '@/api/client'
import { StorageButton } from '@/components/settings/storage/StorageButton'
import { connection } from '@/api/exchange'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { capsuleOf } from '@/components/ui/floatingGap'
import { Reveal, Swap } from '@/components/ui/motion'
import { SteadyLabel } from '@/components/ui/steady-label'
import type { SaveSnapshot } from '@/editor/saveController'
import { t } from '@/i18n'
import { awayNotice } from '@/lib/awayNotice'
import { connectionLabel } from '@/lib/connectionWatch'
import { inPlace } from '@/lib/place'
import { inShell } from '@/lib/shell'
import { relativeTime } from '@/lib/time'
import type { MergedBy, MergeNews } from './mergeNews'
import { saveLook, textLost, type SaveIcon, type SaveLook } from './saveLook'

const ICONS: Record<SaveIcon, typeof CloudCheck> = {
  'cloud-check': CloudCheck,
  'cloud-upload': CloudUpload,
  'cloud-off': CloudOff,
  'cloud-alert': CloudAlert,
  'laptop-minimal-check': LaptopMinimalCheck,
  'laptop-minimal': LaptopMinimal,
  'triangle-alert': TriangleAlert,
}

const TONES: Record<SaveLook['tone'], string> = {
  muted: 'text-muted-foreground',
  warning: 'text-(--warning-text)',
  destructive: 'text-destructive',
}

interface State {
  snapshot: SaveSnapshot
  // The server holds everything that was typed (nothing is only on this device).
  draftSafe: boolean
  // False when this device's storage refused the text: the open page alone has it.
  kept: boolean
  // When what the server has was written.
  savedAt: string
  // It is with the engine in the app.
  device?: boolean
  // The source view has a header that cannot be read.
  headerBroken?: boolean
  // An attempt the person asked for is out (useAskedRetry).
  retrying?: boolean
  // One that is made by itself is out.
  trying?: boolean
  // Others' changes are in the text since a moment ago.
  merge?: MergeNews
}
// What the icon and its sentence say besides: that the server cannot be reached.
interface Shown extends State {
  away?: boolean
}

const look = (state: Shown) =>
  saveLook({ ...state, trying: state.trying || state.retrying, local: inPlace(false, true) })
// What needs the person comes before the news.
const mergeSaid = (state: Shown) =>
  state.merge &&
  !state.away &&
  !state.headerBroken &&
  state.snapshot.state !== 'error' &&
  state.snapshot.state !== 'conflict'
    ? state.merge
    : undefined

// Said at the pace of the label at the bottom of the window (lib/connectionLabel), in whose place it is said here.
const labelAway = () => connectionLabel.get() === 'away'
export const useSaidAway = () =>
  useSyncExternalStore(connectionLabel.subscribe, labelAway, labelAway) && inPlace(true, false)
const isAway = () => connection.state() === 'away'

// A press by finger or mouse leaves the focus where it is: in the text, so that a phone's keyboard stays up. Focus that
// comes by the keyboard or from assistive technology is taken as usual.
const PRESS_MS = 700
function useKeptFocus() {
  const held = useRef<{ at: number; on: Element | null }>({ at: 0, on: null })
  const press = (e: PointerEvent | MouseEvent) => {
    const on = document.activeElement
    if (on && on !== document.body && !e.currentTarget.contains(on)) held.current = { at: Date.now(), on }
    e.preventDefault()
  }
  return {
    onPointerDown: press,
    onMouseDown: press,
    onFocus: () => {
      const { at, on } = held.current
      if (Date.now() - at < PRESS_MS && on instanceof HTMLElement && on.isConnected) on.focus()
    },
  }
}

const BUTTON =
  'flex size-9 shrink-0 touch-hit items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/50'
const ICON = 'size-4 pointer-coarse:size-[min(1.25rem,6.5vw)]'

// The same icon on a page that has no editor yet (StillBar). 'kept': the server has the text, as a draft or in the file,
// which have the same icon.
export function SavedIcon({
  state,
  onPress,
}: {
  state: 'kept' | 'saved' | 'drafted' | 'conflict'
  onPress: () => void
}) {
  const { icon, tone, name, text } = look({
    snapshot: { state: state === 'kept' ? 'saved' : state },
    draftSafe: true,
    kept: true,
    savedAt: '',
    away: useSaidAway(),
  })
  const Icon = ICONS[icon]
  const said = name ?? text
  return (
    <button
      type="button"
      data-slot="save-state"
      data-icon={icon}
      aria-haspopup="dialog"
      aria-label={state === 'kept' ? t.editor.save.label : t.fmt.labeled(t.editor.save.label, said)}
      title={state === 'kept' ? undefined : said}
      onClick={onPress}
      className={`${BUTTON} ${TONES[tone]} `}
    >
      <Icon aria-hidden="true" className={ICON} />
    </button>
  )
}

// Where the person's text is, as one icon (saveLook has which); a press says it in a sentence, with the one thing that
// can be done. `snapshot` is the calm one (useCalmSave).
export function SaveIndicator({
  onRetry,
  onOpenConflict,
  onReading,
  className = '',
  ...given
}: State & {
  onRetry: () => void
  onOpenConflict: () => void
  // The news of the merges up to `nth` is shown (true), or gone again.
  onReading?: (now: boolean, nth: number) => void
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const keep = useKeptFocus()
  const state: Shown = { ...given, away: useSaidAway() }
  const { icon, tone, text, name: saveName = text } = look(state)
  // The label need not say it as well while this does. It is told as soon as the connection is away, or it would show
  // for a moment.
  const button = useRef<HTMLButtonElement>(null)
  const gone = useSyncExternalStore(connection.subscribe, isAway, isAway)
  const says = (gone || !!state.away) && look({ ...state, away: true }).icon === 'cloud-off'
  useEffect(() => (says && button.current ? awayNotice.watch(button.current) : undefined), [says])
  const merge = mergeSaid(state)
  const Icon = merge ? UserRoundPen : ICONS[icon]
  const name = merge ? t.editor.save.merged : saveName
  // What was really shown has been read: not a merge that a failure hides. (Taken away while it is open, as another
  // layout does, it has been read too.)
  const shown = useRef<number | undefined>(undefined)
  const nth = merge?.nth
  useEffect(() => {
    if (!open || nth === undefined) return
    shown.current = nth
    onReading?.(true, nth)
  }, [open, nth, onReading])
  const read = useCallback(() => {
    if (shown.current !== undefined) onReading?.(false, shown.current)
    shown.current = undefined
  }, [onReading])
  useEffect(() => read, [read])
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      // Not before it has faded, or its words would change on the way out.
      onOpenChangeComplete={(now) => {
        if (!now) read()
      }}
    >
      <PopoverTrigger
        ref={button}
        data-slot="save-state"
        data-icon={merge ? 'merged' : icon}
        aria-label={t.fmt.labeled(t.editor.save.label, name)}
        title={name}
        {...keep}
        className={`${BUTTON} ${merge ? 'text-brand' : TONES[tone]} ${className}`}
      >
        <Icon aria-hidden="true" className={ICON} />
      </PopoverTrigger>
      <PopoverContent
        contain={false}
        align="start"
        // Beside a title it stands by the left edge of the whole capsule, 68 px in on a phone: it is no wider than what
        // is left up to the bar's 16 px (84), and under 360 px it takes all there is between the 12 px of each side.
        anchor={() => capsuleOf(button.current)}
        data-editor-bar
        initialFocus={(by) => by === 'keyboard'}
        finalFocus={(by) => by === 'keyboard'}
        {...keep}
        className="max-h-(--available-height) w-auto max-w-[min(18rem,var(--available-width),calc(100vw-84px))] overflow-y-auto max-[360px]:w-[calc(100vw-24px)] max-[360px]:max-w-none"
      >
        {merge && <Merged key={merge.nth} who={merge.who} />}
        <Sentence
          {...state}
          onStorage={() => setOpen(false)}
          onAction={(action) => {
            if (action === 'retry') return onRetry()
            setOpen(false)
            onOpenConflict()
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

// Whose changes came into the text, and when; without a name where none is known.
function Merged({ who }: Pick<MergeNews, 'who'>) {
  const [by, setBy] = useState<MergedBy[]>([])
  useEffect(() => {
    let over = false
    who().then(
      (list) => !over && setBy(list),
      () => !over && setBy([]),
    )
    return () => void (over = true)
  }, [who])
  return (
    <div data-slot="merged" className="border-b pb-2">
      <p className="break-words">{t.editor.save.mergedText}</p>
      {by.length > 0 && (
        <ul className="mt-1 text-muted-foreground">
          {by.map(({ name, at }) => (
            <li key={name} className="break-words">
              {t.editor.save.mergedBy(name, relativeTime(at))}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// What the popover says, with the time as it is when it opens.
function Sentence({
  onAction,
  onStorage,
  ...state
}: Shown & { onAction: (action: 'retry' | 'resolve') => void; onStorage: () => void }) {
  const keep = useKeptFocus()
  const { text, action, storage } = look(state)
  const busy = state.retrying || (state.trying && state.snapshot.again !== undefined)
  const { retrying, retryNow, retry: again } = t.editor.save
  const words = [retrying, retryNow, again]
  const retry = busy ? retrying : state.snapshot.again ? retryNow : again
  // The button goes when its work is done; the focus it had goes to the sentence, which says so.
  const sentence = useRef<HTMLParagraphElement>(null)
  const focused = useRef(false)
  useLayoutEffect(() => {
    if (action || !focused.current) return
    focused.current = false
    sentence.current?.focus()
  }, [action])
  return (
    <>
      <Swap on={text}>
        <p ref={sentence} tabIndex={-1} className="break-words outline-none">
          {text}
        </p>
      </Swap>
      <Reveal open={!!action}>
        <Button
          size="sm"
          variant="outline"
          className="self-start aria-disabled:opacity-50"
          {...keep}
          onFocus={(e) => {
            keep.onFocus()
            focused.current = document.activeElement === e.currentTarget
          }}
          onBlur={() => (focused.current = false)}
          // Not `disabled`, which would take the focus away.
          aria-disabled={busy || undefined}
          onClick={() => {
            if (!busy && action) onAction(action)
          }}
        >
          {action === 'resolve' ? t.editor.save.resolve : <SteadyLabel label={retry} also={words} />}
        </Button>
      </Reveal>
      <Reveal open={!!storage && inShell()}>
        <StorageButton size="sm" variant="outline" className="self-start" {...keep} onClick={onStorage} />
      </Reveal>
    </>
  )
}

// What a screen reader hears of saving, unasked: a failure or a conflict as it comes, once for each kind, and that the
// page is saved after one of those or after "Save version". Autosaves say nothing. An attempt the person asked for says
// that it runs, and how it ended, also with the failure of before. The attempts made by themselves say nothing. That
// others' changes came into the text is said once. `snapshot` is the calm one too.
export function SaveNews(state: State) {
  const { snapshot } = state
  const kind =
    snapshot.state === 'conflict'
      ? 'conflict'
      : snapshot.state === 'error'
        ? snapshot.again
          ? // Whatever the server answers meanwhile: one failure.
            snapshot.again === 'offline'
            ? 'network'
            : 'waiting'
          : snapshot.error instanceof ApiError
            ? snapshot.error.code
            : 'other'
        : ''
  const [news, setNews] = useState({ seen: '', kind: '', alert: '', status: '', waiting: false })
  const seen = snapshot.state + kind + (state.retrying ? ' again' : '')
  if (news.seen !== seen) {
    const next = { ...news, seen }
    if (state.retrying) {
      Object.assign(next, { kind: '', alert: '', status: t.editor.save.retrying, waiting: true })
    } else if (kind !== '') {
      // Text that nothing keeps has a notice of its own (EditorSession), which is announced.
      const alert = textLost(snapshot, state.draftSafe, state.kept) ? '' : look({ ...state, trying: false }).text
      if (kind !== news.kind) Object.assign(next, { kind, alert, status: '', waiting: true })
    } else if (snapshot.state === 'saved' || snapshot.state === 'drafted') {
      if (news.waiting) Object.assign(next, { kind: '', alert: '', status: look(state).text, waiting: false })
    } else {
      next.status = ''
      if (snapshot.state === 'committing') next.waiting = true
    }
    setNews(next)
  }
  return (
    <div className="sr-only">
      <span role="alert">{news.alert}</span>
      <span role="status">{news.status}</span>
      <span role="status" data-slot="merge-news">
        {/* (Also under a failure: said again after it, it would be heard twice.) */}
        {/* The key: a second one is heard too. */}
        {state.merge && <span key={state.merge.nth}>{t.editor.save.merged}</span>}
      </span>
    </div>
  )
}
