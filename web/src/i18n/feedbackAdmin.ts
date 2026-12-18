// The words of the administration's Feedback list, in the language of the page. Imported only by the administration,
// which loads on demand.

import { lang } from './index.ts'
import { feedbackAdminEn } from './feedbackAdmin/en-US.ts'
import { feedbackAdminZhCN } from './feedbackAdmin/zh-CN.ts'
import type { FeedbackAdminMessages } from './feedbackAdminTypes.ts'

export type { FeedbackAdminMessages }
export const tfba: FeedbackAdminMessages = lang === 'en' ? feedbackAdminEn : feedbackAdminZhCN
