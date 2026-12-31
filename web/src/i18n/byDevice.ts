// The words for where the pages of this device are: a phone or tablet is "this device", and on a computer the words under
// `computer` stand in place of those. It is asked as each is read, so that one table serves both.

import { inPhoneApp } from '../lib/shell.ts'

export function byDevice<T extends { computer: object }>(words: T): T {
  const computer = words.computer as Partial<T>
  return Object.defineProperties({} as T, {
    ...Object.fromEntries(
      (Object.keys(words) as (keyof T & string)[]).map((key) => [
        key,
        { enumerable: true, get: () => (inPhoneApp() ? words[key] : (computer[key] ?? words[key])) },
      ]),
    ),
  })
}
