// The shape of the words of the drop area (see drop/): the Chinese ones with their literals widened, so the English file
// must have exactly the same keys.

import type { dropZhCN } from './drop/zh-CN.ts'
import type { Widen } from './types.ts'

export type DropMessages = Widen<typeof dropZhCN>
