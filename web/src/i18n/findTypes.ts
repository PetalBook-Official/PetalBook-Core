// The shape of the words of the search of the settings (see find/): the Chinese ones with their literals widened.

import type { findZhCN } from './find/zh-CN.ts'
import type { Widen } from './types.ts'

export type FindMessages = Widen<typeof findZhCN>
