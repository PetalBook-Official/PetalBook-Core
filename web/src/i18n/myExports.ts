// The words of My exports and of the background export, in the language of the page.

import { pick } from './current.ts'
import { myExportsEn } from './myExports/en-US.ts'
import { myExportsZhCN } from './myExports/zh-CN.ts'
import type { MyExportsMessages } from './myExportsTypes.ts'

export type { MyExportsMessages }
export const tmx: MyExportsMessages = pick({ 'en-US': myExportsEn, 'zh-CN': myExportsZhCN })
