import { isUnauthenticated } from '@/api/client'
import { connection } from '@/api/exchange'
import { notSafe, unsavedEditors, type SaveController } from './saveController'

// The one answer to whether a page asks before it is left, for all who ask: a button, the swipe of the system, a press on
// another page, signing out, another organization. Text that is on this device holds nobody back, whatever became of its save: the page
// offers it when it is opened again. Only what would be on this screen alone does, from a save that failed until the text is stored
// (`notSafe`), or while the server cannot be reached. (Signed out: the sign-in page takes over, and shows such text to copy.)
//
// It says how things are as of the last time the text was written here, and changes nothing. Who is about to leave
// writes it first (`keepHere`).
// While somebody signs out, the save of an open text has had its time: what is on this screen alone then counts, whatever
// has become of the save.
let hadItsTime = false
export async function onceSavesHadTheirTime<T>(ask: () => Promise<T>): Promise<T> {
  hadItsTime = true
  try {
    return await ask()
  } finally {
    hadItsTime = false
  }
}
export const onScreenAlone = (): SaveController[] => {
  const open = unsavedEditors()
  open.forEach(keepHere)
  return open.filter((c) => !c.keptHere)
}

export function losesText(c: SaveController): boolean {
  const now = c.getSnapshot()
  if (c.keptHere || !c.hasUnsaved() || isUnauthenticated(now.error)) return false
  return hadItsTime || notSafe(now) || connection.state() !== 'good'
}

export function keepHere(c: SaveController): void {
  if (c.hasUnsaved()) c.persistNow()
}

// Something was written that the server does not have, and all of it is on this device.
export function textIsHere(): boolean {
  const open = unsavedEditors()
  open.forEach(keepHere)
  return open.length > 0 && open.every((c) => c.keptHere)
}
