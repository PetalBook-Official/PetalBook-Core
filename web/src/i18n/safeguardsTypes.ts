// The shape of the words of the safeguards on views of people and exports (see safeguards/): the Chinese ones with
// their literals widened, so the English file must have exactly the same keys.

import type { safeguardsZhCN } from './safeguards/zh-CN.ts'
import type { Widen } from './types.ts'

export type SafeguardsMessages = Widen<typeof safeguardsZhCN>
