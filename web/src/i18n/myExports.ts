// The words of My exports and of the background export, in the language of the page.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { myExportsEn } from './myExports/en-US.ts'
import { myExportsZhCN } from './myExports/zh-CN.ts'
import type { MyExportsMessages } from './myExportsTypes.ts'

export type { MyExportsMessages }
// Why an export failed: the text of its code, else the server's own sentence.
export const exportErrorText = (error: string, code = ''): string =>
  Object.hasOwn(tmx.errors, code) ? tmx.errors[code]! : error

// One line of what an export lacks: said from its code, else the server's own line.
export function exportLackText(line: string, lack?: { code: string; space?: string; path?: string; count?: number }) {
  if (!lack) return line
  if (lack.code === 'more' && lack.count) return tmx.lackMore(lack.count)
  if (!Object.hasOwn(tmx.lacks, lack.code)) return line
  return tmx.lackLine([lack.space ?? '', lack.path ?? ''].filter(Boolean), tmx.lacks[lack.code]!)
}

export const tmx: MyExportsMessages = pick({
  'en-US': myExportsEn,
  'zh-CN': myExportsZhCN,
  'zh-TW': zhTW.myExportsZhTW,
})
