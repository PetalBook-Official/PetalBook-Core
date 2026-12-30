// The administration's words, in the language of the page. Imported only by the
// administration, which is loaded on demand: the main bundle does not carry them.

import { adminEn } from './admin/en-US.ts'
import { adminZhCN } from './admin/zh-CN.ts'
import type { AdminMessages } from './adminTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { AdminMessages }
export const ta: AdminMessages = pick({ 'en-US': adminEn, 'zh-CN': adminZhCN, 'zh-TW': zhTW.adminZhTW })
