// The words of the usage overview (docs/api.md, "Usage overview").

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { usageOverviewEn } from './usageOverview/en-US.ts'
import { usageOverviewZhCN } from './usageOverview/zh-CN.ts'
import type { UsageOverviewMessages } from './usageOverviewTypes.ts'

export type { UsageOverviewMessages }
export const tov: UsageOverviewMessages = pick({
  'en-US': usageOverviewEn,
  'zh-CN': usageOverviewZhCN,
  'zh-TW': zhTW.usageOverviewZhTW,
})
