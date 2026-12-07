// The shape of the words of changing several pages at once (see bulk/): the Chinese ones with their literals
// widened, so the English file must have exactly the same keys.

import type { bulkZhCN } from './bulk/zh-CN.ts'
import type { Widen } from './types.ts'

export type BulkMessages = Widen<typeof bulkZhCN>
