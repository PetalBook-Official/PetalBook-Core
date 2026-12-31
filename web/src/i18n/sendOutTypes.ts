// The shape of the words of sending a link or a copy (see sendOut/): the Chinese ones with their literals widened, so the
// English file must have exactly the same keys.

import type { sendOutZhCN } from './sendOut/zh-CN.ts'
import type { Widen } from './types.ts'

export type SendOutMessages = Widen<typeof sendOutZhCN>
