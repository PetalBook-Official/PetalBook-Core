import { useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import {
  CloudAlert,
  CloudCheck,
  CloudOff,
  CloudUpload,
  LaptopMinimal,
  LaptopMinimalCheck,
  TriangleAlert,
} from 'lucide-react'
import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { SaveSnapshot } from '@/editor/saveController'
import { t } from '@/i18n'
import { inPlace } from '@/lib/place'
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
  // The source view has a header that cannot be read.
  headerBroken?: boolean
  // An attempt the person asked for is out (useAskedRetry).
  retrying?: boolean
}

const look = (state: State) => saveLook({ ...state, local: inPlace(false, true) })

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

// Where the person's text is, as one icon (saveLook has which); a press says it in a sentence, with the one thing that
// can be done. `snapshot` is the calm one (useCalmSave).
export function SaveIndicator({
  onRetry,
  onOpenConflict,
  className = '',
  ...state
}: State & {
  onRetry: () => void
  onOpenConflict: () => void
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const keep = useKeptFocus()
  const { icon, tone, text, name = text } = look(state)
  const Icon = ICONS[icon]
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        data-slot="save-state"
        data-icon={icon}
        aria-label={t.fmt.labeled(t.editor.save.label, name)}
        title={name}
        {...keep}
        className={`flex size-9 shrink-0 touch-hit items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${TONES[tone]} ${className}`}
      >
        <Icon aria-hidden="true" className="size-4 pointer-coarse:size-[min(1.25rem,6.5vw)]" />
      </PopoverTrigger>
      <PopoverContent
        contain={false}
        align="start"
        data-editor-bar
        initialFocus={(by) => by === 'keyboard'}
        finalFocus={(by) => by === 'keyboard'}
        {...keep}
        className="w-auto max-w-72 gap-2"
      >
        <Sentence
          {...state}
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

// What the popover says, with the time as it is when it opens.
function Sentence({ onAction, ...state }: State & { onAction: (action: 'retry' | 'resolve') => void }) {
  const keep = useKeptFocus()
  const { text, action } = look(state)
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
      <p ref={sentence} tabIndex={-1} className="break-words outline-none">
        {text}
      </p>
      {action && (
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
          aria-disabled={state.retrying || undefined}
          onClick={() => {
            if (!state.retrying) onAction(action)
          }}
        >
          {action === 'resolve' ? t.editor.save.resolve : state.retrying ? t.editor.save.retrying : t.editor.save.retry}
        </Button>
      )}
    </>
  )
}

// What a screen reader hears of saving, unasked: a failure or a conflict as it comes, once for each kind, and that the
// page is saved after one of those or after "Save version". Autosaves say nothing. An attempt the person asked for says
// that it runs, and how it ended, also with the failure of before. `snapshot` is the calm one too.
export function SaveNews(state: State) {
  const { snapshot } = state
  const kind =
    snapshot.state === 'conflict'
      ? 'conflict'
      : snapshot.state === 'error'
        ? snapshot.error instanceof ApiError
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
      const alert = textLost(snapshot, state.draftSafe, state.kept) ? '' : look(state).text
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
    </div>
  )
}
