// The shape of the words about the connection (see connection/): the Chinese ones with their literals widened, so the
// English file must have exactly the same keys.

import type { connectionZhCN } from './connection/zh-CN.ts'
import type { Widen } from './types.ts'

export type ConnectionMessages = Widen<typeof connectionZhCN>
