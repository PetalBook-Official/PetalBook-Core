// The shape of the entry words (see entry/): the Chinese ones with their literals widened, so the English file must
// have exactly the same keys.

import type { entryZhCN } from './entry/zh-CN.ts'
import type { Widen } from './types.ts'

export type EntryMessages = Widen<typeof entryZhCN>
