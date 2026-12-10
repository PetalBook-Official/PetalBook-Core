// The shape of the words of public pages (see publish/): the Chinese ones with their literals widened, so the English
// file must have exactly the same keys.

import type { publishZhCN } from './publish/zh-CN.ts'
import type { Widen } from './types.ts'

export type PublishMessages = Widen<typeof publishZhCN>
