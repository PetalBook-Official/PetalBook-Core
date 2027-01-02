// The words of the check page of a space, in the language of the page. Imported only by the page, which loads on
// demand: the main bundle does not carry them.

import { checksEn } from './checks/en-US.ts'
import { checksZhCN } from './checks/zh-CN.ts'
import type { ChecksMessages } from './checksTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { ChecksMessages }
export const ct: ChecksMessages = pick({ 'en-US': checksEn, 'zh-CN': checksZhCN, 'zh-TW': zhTW.checksZhTW })
