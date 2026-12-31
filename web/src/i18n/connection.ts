// The words about the connection to the server, in the language of the page.

import { connectionEn } from './connection/en-US.ts'
import { connectionZhCN } from './connection/zh-CN.ts'
import type { ConnectionMessages } from './connectionTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { inPlace } from '../lib/place.ts'

export type { ConnectionMessages }
const words: ConnectionMessages = pick({ 'en-US': connectionEn, 'zh-CN': connectionZhCN, 'zh-TW': zhTW.connectionZhTW })

// Of the app itself, wherever the page's data is: its engine for the spaces kept here does not answer (api/engine).
export function wordsHere(of: ConnectionMessages): ConnectionMessages {
  const all = { ...of, ...(of.local as Partial<ConnectionMessages>) }
  return { ...all, bar: { ...all.bar, ...of.engine } }
}
export const tcnHere: ConnectionMessages = wordsHere(words)

// The pages of this person's own computer have no connection that comes and goes: what does not answer is the app itself.
// Where the data is becomes known with the session, so each word is chosen as it is read.
const local: Partial<ConnectionMessages> = words.local
export const tcn = Object.defineProperties({} as ConnectionMessages, {
  ...Object.fromEntries(
    (Object.keys(words) as (keyof ConnectionMessages)[]).map((key) => [
      key,
      { enumerable: true, get: () => inPlace(words[key], local[key] ?? words[key]) },
    ]),
  ),
})
