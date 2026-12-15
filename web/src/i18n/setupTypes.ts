// The shape of the words of the setup guides (see setup/): the Chinese ones with their literals widened, so the
// English file must have exactly the same keys.

import type { setupZhCN } from './setup/zh-CN.ts'
import type { Widen } from './types.ts'

export type SetupMessages = Widen<typeof setupZhCN>
