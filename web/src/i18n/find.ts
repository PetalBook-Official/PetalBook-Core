// The words of the search of the settings and of the administration.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { findEn } from './find/en-US.ts'
import { findZhCN } from './find/zh-CN.ts'
import type { FindMessages } from './findTypes.ts'

export type { FindMessages }
export const tfd: FindMessages = pick({ 'en-US': findEn, 'zh-CN': findZhCN, 'zh-TW': zhTW.findZhTW })
