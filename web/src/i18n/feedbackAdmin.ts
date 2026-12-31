// The words of the administration's Feedback list, in the language of the page. Imported only by the administration,
// which loads on demand.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { feedbackAdminEn } from './feedbackAdmin/en-US.ts'
import { feedbackAdminZhCN } from './feedbackAdmin/zh-CN.ts'
import type { FeedbackAdminMessages } from './feedbackAdminTypes.ts'

export type { FeedbackAdminMessages }
export const tfba: FeedbackAdminMessages = pick({
  'en-US': feedbackAdminEn,
  'zh-CN': feedbackAdminZhCN,
  'zh-TW': zhTW.feedbackAdminZhTW,
})
