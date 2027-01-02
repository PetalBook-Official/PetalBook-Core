// The shape of the words of push (see pushAdmin/): the Chinese ones with their literals widened, so the English file
// must have exactly the same keys.

import type { pushAdminZhCN } from './pushAdmin/zh-CN.ts'
import type { Widen } from './types.ts'

export type PushAdminMessages = Widen<typeof pushAdminZhCN>
