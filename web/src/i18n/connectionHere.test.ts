import { expect, it } from 'vitest'
import { connectionEn } from './connection/en-US'
import { connectionZhCN } from './connection/zh-CN'
import { wordsHere } from './connection'

// The row above the app when its own engine does not answer (components/OfflineBar), on a phone too. In a window 375 px
// wide the text has two lines beside the button: a Chinese letter of 14 px is as wide as it is high.
it.each([
  ['zh-CN', connectionZhCN],
  ['en-US', connectionEn],
])('the words of the engine fit a narrow row, and name no computer: %s', (_, words) => {
  const here = wordsHere(words)
  const { kept, keptBrief, keptShort } = here.bar
  expect(`${kept}${keptBrief}${keptShort}`).not.toMatch(/computer|电脑/)
  const said = here.whole(here.label.away, keptBrief)
  const wide = [...said].reduce((w, c) => w + (c > '\u2e7f' ? 14 : 7), 0)
  expect(wide).toBeLessThanOrEqual(2 * 220)
})
