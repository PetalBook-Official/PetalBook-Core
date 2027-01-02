// The words of reports and content rules, in the language of the page.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { moderationEn } from './moderation/en-US.ts'
import { moderationZhCN } from './moderation/zh-CN.ts'
import type { ModerationMessages } from './moderationTypes.ts'

export type { ModerationMessages }
export const tmo: ModerationMessages = pick({
  'en-US': moderationEn,
  'zh-CN': moderationZhCN,
  'zh-TW': zhTW.moderationZhTW,
})
