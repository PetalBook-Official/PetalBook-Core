// The words of copying the pages of a phone to the account (docs/design/apps.md, §6.8), picked in the language of the page.

import { copyPagesEn } from './copyPages/en-US.ts'
import { copyPagesZhCN } from './copyPages/zh-CN.ts'
import type { CopyPagesMessages } from './copyPagesTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { CopyPagesMessages }
export const tcp: CopyPagesMessages = pick({
  'en-US': copyPagesEn as CopyPagesMessages,
  'zh-CN': copyPagesZhCN,
  'zh-TW': zhTW.copyPagesZhTW,
})
