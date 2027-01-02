// The shape of the words of the administration's "System status" (see systemStatus/): the Chinese ones with their
// literals widened, so the English file must have exactly the same keys.

import type { systemStatusZhCN } from './systemStatus/zh-CN.ts'
import type { Widen } from './types.ts'

export type SystemStatusMessages = Widen<typeof systemStatusZhCN>
