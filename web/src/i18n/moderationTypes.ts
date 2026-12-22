// The shape of the words of reports and content rules (see moderation/): the Chinese ones with their literals widened, so
// the English file must have exactly the same keys.

import type { moderationZhCN } from './moderation/zh-CN.ts'
import type { Widen } from './types.ts'

export type ModerationMessages = Widen<typeof moderationZhCN>
