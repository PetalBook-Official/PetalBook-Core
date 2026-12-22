// The shape of the words of the administration's Reports list (see reportsAdmin/): the Chinese ones with their literals
// widened, so the English file must have exactly the same keys.

import type { reportsAdminZhCN } from './reportsAdmin/zh-CN.ts'
import type { Widen } from './types.ts'

export type ReportsAdminMessages = Widen<typeof reportsAdminZhCN>
