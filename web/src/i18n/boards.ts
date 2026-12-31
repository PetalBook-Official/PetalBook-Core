// The words of the board, continuous reading and the tools of a view, in the language of the page. Imported only
// by those, which load on demand: the main bundle does not carry them.

import { boardsEn } from './boards/en-US.ts'
import { boardsZhCN } from './boards/zh-CN.ts'
import type { BoardsMessages } from './boardsTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { BoardsMessages }
export const tb: BoardsMessages = pick({ 'en-US': boardsEn, 'zh-CN': boardsZhCN, 'zh-TW': zhTW.boardsZhTW })
