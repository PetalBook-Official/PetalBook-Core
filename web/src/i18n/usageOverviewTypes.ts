// The shape of the words of the usage overview (see usage/): the Chinese ones with their literals widened.

import type { Widen } from './types.ts'
import type { usageOverviewZhCN } from './usageOverview/zh-CN.ts'

export type UsageOverviewMessages = Widen<typeof usageOverviewZhCN>
