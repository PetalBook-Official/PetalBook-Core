// The shape of the words of moving spaces between storage modes (see moves/): the Chinese ones with their literals
// widened, so the English file must have exactly the same keys.

import type { movesZhCN } from './moves/zh-CN.ts'
import type { Widen } from './types.ts'

export type MovesMessages = Widen<typeof movesZhCN>
