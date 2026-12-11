// The shape of the words of the administration's Feedback list (see feedbackAdmin/): the Chinese ones with their
// literals widened, so the English file must have exactly the same keys.

import type { feedbackAdminZhCN } from './feedbackAdmin/zh-CN.ts'
import type { Widen } from './types.ts'

export type FeedbackAdminMessages = Widen<typeof feedbackAdminZhCN>
