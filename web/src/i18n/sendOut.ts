// The words of sending a page to another app (docs/design/apps.md §7.11), in the language of the page.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { sendOutEn } from './sendOut/en-US.ts'
import { sendOutZhCN } from './sendOut/zh-CN.ts'
import type { SendOutMessages } from './sendOutTypes.ts'

export type { SendOutMessages }
export const tso: SendOutMessages = pick({ 'en-US': sendOutEn, 'zh-CN': sendOutZhCN, 'zh-TW': zhTW.sendOutZhTW })
