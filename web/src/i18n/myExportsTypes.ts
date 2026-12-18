// The shape of the words of My exports (see myExports/): the Chinese ones with their literals widened, so the English
// file must have exactly the same keys.

import type { myExportsZhCN } from './myExports/zh-CN.ts'
import type { Widen } from './types.ts'

export type MyExportsMessages = Widen<typeof myExportsZhCN>
