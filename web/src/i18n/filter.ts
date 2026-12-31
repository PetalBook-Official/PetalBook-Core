// The words of the word filter, in the language of the page.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { filterEn } from './filter/en-US.ts'
import { filterZhCN } from './filter/zh-CN.ts'
import type { FilterMessages } from './filterTypes.ts'

export type { FilterMessages }
export const tfl: FilterMessages = pick({ 'en-US': filterEn, 'zh-CN': filterZhCN, 'zh-TW': zhTW.filterZhTW })
