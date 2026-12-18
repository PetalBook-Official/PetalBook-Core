// The words of moving spaces between storage modes (docs/api.md, "When the mode changes"), in the language of the page.

import { lang } from './index.ts'
import { movesEn } from './moves/en-US.ts'
import { movesZhCN } from './moves/zh-CN.ts'
import type { MovesMessages } from './movesTypes.ts'

export type { MovesMessages }
export const tm: MovesMessages = lang === 'en' ? movesEn : movesZhCN
