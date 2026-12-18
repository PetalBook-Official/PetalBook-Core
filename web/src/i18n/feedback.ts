// The words of the "Send feedback" dialog, in the language of the page.

import { lang } from './index.ts'
import { feedbackEn } from './feedback/en-US.ts'
import { feedbackZhCN } from './feedback/zh-CN.ts'
import type { FeedbackMessages } from './feedbackTypes.ts'

export type { FeedbackMessages }
export const tfb: FeedbackMessages = lang === 'en' ? feedbackEn : feedbackZhCN
