import { isUnauthenticated } from '@/api/client'
import { connection } from '@/api/exchange'
import { unsavedEditors, type SaveController } from './saveController'

// The one answer to whether a page asks before it is left inside the app, for all who ask: a button, the swipe of the
// system, a press on another page. Text that is on this device holds nobody back, whatever became of its save: the page
// offers it when it is opened again. Only what would be on this screen alone does, once a save has failed or the server
// cannot be reached. (Signed out: the sign-in page takes over, and shows such text to copy.)
//
// Not for what ends more than the page: signing out asks about all that the server does not have.
//
// It says how things are as of the last time the text was written here, and changes nothing. Who is about to leave
// writes it first (`keepHere`).
export function losesText(c: SaveController): boolean {
  const { state, error } = c.getSnapshot()
  if (c.keptHere || !c.hasUnsaved() || isUnauthenticated(error)) return false
  return state === 'error' || state === 'conflict' || connection.state() !== 'good'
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
