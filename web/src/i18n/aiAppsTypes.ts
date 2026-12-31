// The shape of the words of AI apps and tokens (see aiApps/): the Chinese ones with their literals widened, so the
// English file must have exactly the same keys.

import type { aiAppsZhCN } from './aiApps/zh-CN.ts'
import type { Widen } from './types.ts'

export type AIAppsMessages = Widen<typeof aiAppsZhCN>
