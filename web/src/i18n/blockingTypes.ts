// The shape of the words of blocking and invitations (see blocking/): the Chinese ones with their literals widened, so
// the English file must have exactly the same keys.

import type { blockingZhCN } from './blocking/zh-CN.ts'
import type { Widen } from './types.ts'

export type BlockingMessages = Widen<typeof blockingZhCN>
