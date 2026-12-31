// The shape of the words of About (see about/): the Chinese ones with their literals widened.

import type { aboutZhCN } from './about/zh-CN.ts'
import type { Widen } from './types.ts'

export type AboutMessages = Widen<typeof aboutZhCN>
