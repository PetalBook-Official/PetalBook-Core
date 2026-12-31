// The shape of the words of third-party apps and tokens (see thirdParty/): the Chinese ones with their literals widened, so the
// English file must have exactly the same keys.

import type { thirdPartyZhCN } from './thirdParty/zh-CN.ts'
import type { Widen } from './types.ts'

export type ThirdPartyMessages = Widen<typeof thirdPartyZhCN>
