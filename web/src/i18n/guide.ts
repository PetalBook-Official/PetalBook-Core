// The words of the shared setup guide: its buttons and labels. What each guide says is with the connection it sets
// up (setup.ts).

import { guideEn } from './guide/en-US.ts'
import { guideZhCN } from './guide/zh-CN.ts'
import type { GuideMessages } from './guideTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { GuideMessages }
export const tgd: GuideMessages = pick({ 'en-US': guideEn, 'zh-CN': guideZhCN, 'zh-TW': zhTW.guideZhTW })
