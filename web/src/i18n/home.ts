// The words of the home page and of the pages that set it up (the space's "Home" settings), in the language of the
// page. Imported only by those, which load on demand: the main bundle does not carry them.

import { homeEn } from './home/en-US.ts'
import { homeZhCN } from './home/zh-CN.ts'
import type { HomeMessages } from './homeTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { HomeMessages }
export const th: HomeMessages = pick({ 'en-US': homeEn, 'zh-CN': homeZhCN, 'zh-TW': zhTW.homeZhTW })
