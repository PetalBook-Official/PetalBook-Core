// The shape of the words of the feedback dialog (see feedback/): the Chinese ones with their literals widened, so the
// English file must have exactly the same keys.

import type { feedbackZhCN } from './feedback/zh-CN.ts'
import type { Widen } from './types.ts'

export type FeedbackMessages = Widen<typeof feedbackZhCN>
