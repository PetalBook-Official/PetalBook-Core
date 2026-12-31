// Whether a person was asked on this device to keep their personal space here (docs/design/apps.md, §6.8): once, in the
// introduction. What they chose is the app's to know; that they were asked is written here, so that a space they let go
// later is not offered again.

import { useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { useSession, useSpaces } from '@/api/hooks'
import { useCopies } from '@/hooks/use-copies'
import { t } from '@/i18n'
import { tk } from '@/i18n/kept'
import { currentPersonId } from './currentPerson'
import { useToldFeature } from './features'
import { isOn } from './known'
import { lastingStorage } from './lastingStorage'
import { setCopy, type Kept } from './shell'
import { viewAsId } from './viewAs'

const keyOf = (who: string) => `pb.keep-asked.${who}`
const listeners = new Set<() => void>()
// (Answered in another window, it is not asked in this one any more.)
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  window.addEventListener('storage', fn)
  return () => {
    listeners.delete(fn)
    window.removeEventListener('storage', fn)
  }
}
// (Where nothing can be written down it would be asked at every start: not at all, then.)
function wasAsked(who: string): boolean {
  try {
    return localStorage.getItem(keyOf(who)) !== null
  } catch {
    return true
  }
}

/** The personal space, while the question is still to be put. */
export function useKeepOffer(): string | null {
  const who = useSession().data?.user?.id
  const spaces = useSpaces().data?.spaces
  const { on, copies } = useCopies()
  // It is asked once: not by what was allowed last time.
  const allowed = isOn(useToldFeature('features.offline'))
  const asked = useSyncExternalStore(subscribe, () => !who || wasAsked(who))
  const own = spaces?.find((s) => s.personal && !s.disabled)?.id
  if (!on || asked || !allowed || !own || viewAsId() !== null) return null
  return copies.some((c) => c.space === own) ? null : own
}

/** What was chosen, on the page about it. Who leaves it without choosing keeps what everybody has: the pages they opened. */
export function answerKeep(space: string, keep: boolean, openStorage?: () => void): void {
  const who = currentPersonId()
  if (who === null) return
  try {
    lastingStorage()?.setItem(keyOf(who), '1')
  } catch {
    // Asked again another time.
  }
  listeners.forEach((fn) => fn())
  if (keep) letCopy(space, true, openStorage)
}
/** Who comes back to that page may choose again. */
export const letCopy = (space: string, keep: boolean, openStorage?: () => void): void =>
  void setCopy(space, keep).then((done) => done !== 'done' && sayNotKept(done, openStorage))
/** Says that a space could not be kept, or let go; for a full device with the way to what takes its room. */
export function sayNotKept(why: Kept, openStorage?: () => void): void {
  if (why !== 'full' || !openStorage) return void toast.error(why === 'full' ? tk.keepFull : tk.keepFailed)
  toast.error(tk.keepFull, { action: { label: t.settingsUi.sections.storage, onClick: openStorage } })
}
