// The words of the step that asks a person to verify again before a high-risk action, in the language of the page.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { reverifyEn } from './reverify/en-US.ts'
import { reverifyZhCN } from './reverify/zh-CN.ts'
import type { ReverifyMessages } from './reverifyTypes.ts'

export type { ReverifyMessages }
export const tr: ReverifyMessages = pick({ 'en-US': reverifyEn, 'zh-CN': reverifyZhCN, 'zh-TW': zhTW.reverifyZhTW })
