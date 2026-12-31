// The words of the "Send feedback" dialog, in the language of the page.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { feedbackEn } from './feedback/en-US.ts'
import { feedbackZhCN } from './feedback/zh-CN.ts'
import type { FeedbackMessages } from './feedbackTypes.ts'

export type { FeedbackMessages }
export const tfb: FeedbackMessages = pick({ 'en-US': feedbackEn, 'zh-CN': feedbackZhCN, 'zh-TW': zhTW.feedbackZhTW })
