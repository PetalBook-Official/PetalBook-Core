// The words of the drop area, in the language of the page.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { dropEn } from './drop/en-US.ts'
import { dropZhCN } from './drop/zh-CN.ts'
import type { DropMessages } from './dropTypes.ts'

export type { DropMessages }
export const tdr: DropMessages = pick({ 'en-US': dropEn, 'zh-CN': dropZhCN, 'zh-TW': zhTW.dropZhTW })
