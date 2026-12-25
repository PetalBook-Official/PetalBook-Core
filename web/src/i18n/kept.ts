// The words of the spaces a phone's app keeps on the device, picked in the language of the page.

import { keptEn } from './kept/en-US.ts'
import { keptZhCN } from './kept/zh-CN.ts'
import type { KeptMessages } from './keptTypes.ts'
import { pick } from './current.ts'

export type { KeptMessages }
export const tk: KeptMessages = pick({ 'en-US': keptEn as KeptMessages, 'zh-CN': keptZhCN })
