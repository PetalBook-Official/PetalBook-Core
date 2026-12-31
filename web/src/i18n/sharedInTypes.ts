// The shape of the words of saving shared content (see sharedIn/): the Chinese ones with their literals widened, so the
// English file must have exactly the same keys.

import type { sharedInZhCN } from './sharedIn/zh-CN.ts'
import type { Widen } from './types.ts'

export type SharedInMessages = Widen<typeof sharedInZhCN>
