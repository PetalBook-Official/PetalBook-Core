import {
  createContext,
  Fragment,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
  type ReactNode,
  type RefObject,
} from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { t } from '@/i18n'
import { cn } from '@/lib/utils'

// The app's own question before something is lost, in place of `window.confirm`: that one shows the address of the
// server on Android, is answered "no" by itself in the iPhone app, and looks like neither. All of them are opened here.
//
//   const { ask, question } = useQuestion(open)
//   const close = async () => {
//     if (entered && !(await ask(t.spaces.discardNew))) return
//     onClose()
//   }
//   return <Dialog …>…{question}</Dialog>
//
// `question` is drawn inside the root of the dialog that asks (not in a form), so that it lies over it and the two
// share the focus and the scroll lock. A page that is left asks through components/layout/LeaveQuestion.
//
// The answer comes later than that of `window.confirm`, and the app goes on meanwhile:
// - One question is shown at a time. Another part's waits for its turn; a part that is asking already is told no.
// - It goes, answered no, with the part that asked, and once there is nothing to lose any more (`stands`).
// - Nothing is sent or closed until it is answered, so a no leaves everything as it was.

export interface Question {
  /** What would be lost. */
  title: string
  text: string
  /** What the buttons do, where it is not "Discard changes" and "Keep editing". */
  discard?: string
  keep?: string
  /** Under the text: what it is about, one by one. The question has more room then, and is a sheet on a phone. */
  details?: ReactNode
  /** Around all of it, for one whose details can be looked at in its place (device/WithChange). */
  around?: ComponentType<{ children: ReactNode }>
  className?: string
}

interface Asked {
  show: () => void
  reply: (yes: boolean) => void
}
// The first is on the screen.
const line: Asked[] = []
function leaveLine(asked: Asked, yes: boolean) {
  const at = line.indexOf(asked)
  if (at < 0) return
  line.splice(at, 1)
  asked.reply(yes)
  if (at === 0) line[0]?.show()
}

/** For a question with a frame of its own: `show` is called when it is its turn. Returns how to leave the line. */
export function takeTurn(show: () => void): () => void {
  const asked = { show, reply: () => undefined }
  line.push(asked)
  if (line[0] === asked) show()
  return () => leaveLine(asked, false)
}

// One back of a phone may close more than one layer (lib/layers): the one that closed a question does not ask it again.
let declined = false
function justDeclined() {
  declined = true
  setTimeout(() => (declined = false))
}

// What is shown in the place of a question, and how it is closed: Escape goes back to the question then.
export const InnerStep = createContext<RefObject<(() => void) | null> | null>(null)
/** Says that something in the question is shown in its place (null: nothing is), and what goes back. */
export function useInnerStep(back: (() => void) | null) {
  const innerRef = use(InnerStep)
  useLayoutEffect(() => {
    if (!innerRef || !back) return
    innerRef.current = back
    return () => void (innerRef.current = null)
  }, [innerRef, back])
}

/** The dialog of a question: it is closed by `onDecline` alone (Escape, the back of a phone, a part that closes it). */
export function QuestionFrame({
  open,
  onDecline,
  onGone,
  busy,
  children,
  ...props
}: {
  open: boolean
  onDecline: () => void
  // It has left the screen.
  onGone: () => void
  // It cannot be closed now.
  busy?: boolean
} & ComponentProps<typeof AlertDialogContent>) {
  // Escape is the question's alone, whatever it lies over: a dialog that is not around it in the tree (the settings over
  // a page that asks) would hear it too. The key that opened the question, still held down, does not answer it.
  const decline = useRef(onDecline)
  const inner = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    decline.current = () => {
      if (inner.current) return inner.current()
      if (busy) return
      justDeclined()
      onDecline()
    }
  })
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat) decline.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])
  return (
    <AlertDialog
      open={open}
      busy={busy}
      onOpenChange={(o) => !o && decline.current()}
      onOpenChangeComplete={(o) => !o && onGone()}
    >
      <AlertDialogContent data-question="" {...props}>
        <InnerStep value={inner}>{children}</InnerStep>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function useQuestion(stands = true): {
  ask: (q: Question) => Promise<boolean>
  /** Takes the question away, answered no. */
  withdraw: () => void
  /** Whether an answer is still to come. */
  asking: () => boolean
  question: ReactNode
} {
  const [shown, setShown] = useState<{ q: Question; open: boolean } | null>(null)
  const mine = useRef<Asked | null>(null)
  const here = useRef(false)
  const keep = useRef<HTMLButtonElement>(null)

  const end = useCallback((yes: boolean) => {
    const asked = mine.current
    if (!asked) return
    mine.current = null
    setShown((s) => s && { ...s, open: false })
    leaveLine(asked, yes)
  }, [])
  const withdraw = useCallback(() => end(false), [end])
  const asking = useCallback(() => mine.current !== null, [])
  const ask = useCallback(
    (q: Question) =>
      new Promise<boolean>((reply) => {
        if (!here.current || mine.current || declined) return reply(false)
        const asked = { reply, show: () => setShown({ q, open: true }) }
        mine.current = asked
        line.push(asked)
        if (line[0] === asked) asked.show()
      }),
    [],
  )

  useLayoutEffect(() => {
    here.current = true
    return () => {
      here.current = false
      withdraw()
    }
  }, [withdraw])
  useEffect(() => {
    if (!stands) withdraw()
  }, [stands, withdraw])

  const Around = shown?.q.around ?? Fragment
  const question = shown && (
    <QuestionFrame
      open={shown.open}
      onDecline={withdraw}
      onGone={() => setShown((s) => (s?.open ? s : null))}
      initialFocus={keep}
      {...(shown.q.details ? { sheet: true, className: cn('data-[size=default]:sm:max-w-md', shown.q.className) } : {})}
    >
      <Around>
        <AlertDialogHeader>
          <AlertDialogTitle>{shown.q.title}</AlertDialogTitle>
          <AlertDialogDescription>{shown.q.text}</AlertDialogDescription>
        </AlertDialogHeader>
        {shown.q.details}
        <AlertDialogFooter>
          <AlertDialogCancel ref={keep} data-answer="keep">
            {shown.q.keep ?? t.question.keep}
          </AlertDialogCancel>
          <AlertDialogAction type="button" variant="destructive" data-answer="discard" onClick={() => end(true)}>
            {shown.q.discard ?? t.question.discard}
          </AlertDialogAction>
        </AlertDialogFooter>
      </Around>
    </QuestionFrame>
  )
  return { ask, withdraw, asking, question }
}
