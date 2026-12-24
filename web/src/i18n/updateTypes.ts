// The shape of the words of the app's updates (see update/): the Chinese ones with their literals widened.

import type { updateZhCN } from './update/zh-CN.ts'
import type { Widen } from './types.ts'

export type UpdateMessages = Widen<typeof updateZhCN>
