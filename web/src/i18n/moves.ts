// The words of moving spaces between storage modes (docs/api.md, "When the mode changes"), in the language of the page.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { movesEn } from './moves/en-US.ts'
import { movesZhCN } from './moves/zh-CN.ts'
import type { MovesMessages } from './movesTypes.ts'

export type { MovesMessages }
export const tm: MovesMessages = pick({ 'en-US': movesEn, 'zh-CN': movesZhCN, 'zh-TW': zhTW.movesZhTW })
