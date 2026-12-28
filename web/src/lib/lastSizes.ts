// The sizes that Settings, Storage showed last, kept with the person's answers (lib/lastAnswers) and gone with them: the
// page draws them at once and asks again beside it.

import { filesOfPerson, keepOfPerson, ofPerson } from './lastAnswers'

const nameOf = (what: string) => `sizes:${what}`

export function keepSizes(what: string, data: unknown): void {
  const who = filesOfPerson()?.who
  if (who !== undefined) keepOfPerson(who, nameOf(what), { data }, Date.now())
}
/** Undefined: none was kept. */
export function lastSizes<T>(what: string): T | undefined {
  const who = filesOfPerson()?.who
  return who === undefined ? undefined : ofPerson<{ data: T }>(who, nameOf(what))?.data
}
