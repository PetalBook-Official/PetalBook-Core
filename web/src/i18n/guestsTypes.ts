// The shape of the words of editing without an account (see guests/): the Chinese ones with their literals widened, so
// the English file must have exactly the same keys.

import type { guestsZhCN } from './guests/zh-CN.ts'
import type { Widen } from './types.ts'

export type GuestsMessages = Widen<typeof guestsZhCN>
