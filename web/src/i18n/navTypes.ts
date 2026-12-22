// The shape of the words of the phone's bar and of "Me" (see nav/): the Chinese ones with their literals widened, so the
// English file must have exactly the same keys.

import type { navZhCN } from './nav/zh-CN.ts'
import type { Widen } from './types.ts'

export type NavMessages = Widen<typeof navZhCN>
