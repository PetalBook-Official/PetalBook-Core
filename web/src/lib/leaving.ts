// A page that asks before it is left is asked by the router, which knows of navigations only. What ends the page by
// other means (signing out) asks here first, before anything is done.

// `ask` answers whether the page may be left: true when it has nothing to lose, else what the person says, which may
// take a while (components/layout/LeaveQuestion). `stayed` takes a yes back when what it was asked for failed.
interface Question {
  ask: () => boolean | Promise<boolean>
  stayed?: () => unknown
}
const questions = new Set<Question>()
let quiet = false

export function onMayLeave(ask: Question['ask'], stayed?: Question['stayed']): () => void {
  const question = { ask, stayed }
  questions.add(question)
  return () => void questions.delete(question)
}

let asked = false
// One part is asked after the other. A no takes back the yes that another part was given before. Asked again before the
// person has answered, it says no, and the first goes on. Who asks looks again at what may have changed meanwhile.
export async function mayLeave(): Promise<boolean> {
  if (asked) return false
  asked = true
  try {
    for (const q of [...questions])
      if (!(await q.ask())) {
        didNotLeave()
        return false
      }
    return true
  } finally {
    asked = false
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
