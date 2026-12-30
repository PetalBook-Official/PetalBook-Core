// The Traditional Chinese texts, which only those who read them download: the page's first script reads them, all in
// one file, before the app that is written with them (src/boot.ts). For everybody else this stays empty, and so
// nothing here may be read but through `pick`, or behind a `?.`.

import { content } from './current.ts'

type Texts = typeof import('./zhTWTexts.ts')

export const zhTW = {} as Texts

/** What is there of the texts: all of them on a page in Traditional Chinese, nothing on any other. */
export const zhTWIfRead: Partial<Texts> = zhTW

export async function readTexts(): Promise<void> {
  if (content !== 'zh-TW') return
  try {
    Object.assign(zhTW, await import('./zhTWTexts.ts'))
  } catch {
    // They did not come: `pick` takes the Simplified ones, and the next load asks again.
  }
}
