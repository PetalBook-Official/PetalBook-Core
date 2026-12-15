// The shape of the words of the setup guides (see guide/): the Chinese ones with their literals widened, so the
// English file must have exactly the same keys.

import type { guideZhCN } from './guide/zh-CN.ts'
import type { Widen } from './types.ts'

export type GuideMessages = Widen<typeof guideZhCN>
