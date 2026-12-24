// A page that asks before it is left is asked by the router, which knows of navigations only. What ends the page by
// other means (signing out) asks here first, before anything is done.

// `ask` answers whether the page may be left: true when it has nothing to lose, else what the person says, which may
// take a while (components/layout/LeaveQuestion); when `signal` aborts, the question goes, answered no. `stayed` takes a yes back when what it was asked for failed.
// `signingOut`: it is asked before the person is signed out.
interface Question {
  ask: (signal?: AbortSignal, signingOut?: boolean) => boolean | Promise<boolean>
  stayed?: () => unknown
}
const questions = new Set<Question>()
let quiet = false

export function onMayLeave(ask: Question['ask'], stayed?: Question['stayed']): () => void {
  const question = { ask, stayed }
  questions.add(question)
  return () => void questions.delete(question)
}

let asked: object | null = null
// One part is asked after the other. A no takes back the yes that another part was given before. Asked again before the
// person has answered, it says no, and the first goes on. Who asks looks again at what may have changed meanwhile, and aborts
// `signal` once it is gone itself (a dialog that was closed): the question lies on the page behind, and would stay. What
// asks after that is asked afresh, at once.
export async function mayLeave(signal?: AbortSignal, signingOut = false): Promise<boolean> {
  if (asked || signal?.aborted) return false
  const mine = (asked = {})
  const over = () => {
    if (asked === mine) asked = null
  }
  const takeBack = () => {
    over()
    didNotLeave()
  }
  signal?.addEventListener('abort', takeBack, { once: true })
  try {
    for (const q of [...questions]) {
      const yes = await q.ask(signal, signingOut)
      if (signal?.aborted) return false
      if (!yes) {
        didNotLeave()
        return false
      }
    }
    return true
  } finally {
    signal?.removeEventListener('abort', takeBack)
    over()
  }
}

export const didNotLeave = (): void => questions.forEach((q) => q.stayed?.())

// The navigation made by `go` is not asked about again. The router calls its blocker within `navigate`, so this holds
// for that call alone.
export function withoutAsking(go: () => void): void {
  quiet = true
  try {
    go()
  } finally {
    quiet = false
  }
}

export const isAsking = (): boolean => !quiet
