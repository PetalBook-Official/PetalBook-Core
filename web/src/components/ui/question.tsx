import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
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

// One back of a phone may close more than one layer (lib/layers): the one that closed a question does not ask it again.
let declined = false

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
  const decline = useCallback(() => {
    declined = true
    setTimeout(() => (declined = false))
    end(false)
  }, [end])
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

  // Escape is the question's alone, whatever it lies over: a dialog that is not around it in the tree (the settings over
  // a page that asks) would hear it too. The key that opened the question, still held down, does not answer it.
  const open = shown?.open ?? false
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat) decline()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, decline])

  const question = shown && (
    <AlertDialog
      open={shown.open}
      onOpenChange={(o) => !o && decline()}
      onOpenChangeComplete={(o) => !o && setShown((s) => (s?.open ? s : null))}
    >
      <AlertDialogContent data-question="" initialFocus={keep}>
        <AlertDialogHeader>
          <AlertDialogTitle>{shown.q.title}</AlertDialogTitle>
          <AlertDialogDescription>{shown.q.text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-3">
          <AlertDialogCancel ref={keep} data-answer="keep">
            {shown.q.keep ?? t.question.keep}
          </AlertDialogCancel>
          <AlertDialogAction type="button" variant="destructive" data-answer="discard" onClick={() => end(true)}>
            {shown.q.discard ?? t.question.discard}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
  return { ask, withdraw, asking, question }
}
