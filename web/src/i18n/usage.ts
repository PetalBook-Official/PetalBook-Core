// The words of quotas and usage, in the language of the page.

import { usageEn } from './usage/en-US.ts'
import { usageZhCN } from './usage/zh-CN.ts'
import type { UsageMessages } from './usageTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { UsageMessages }
export const tu: UsageMessages = pick({ 'en-US': usageEn, 'zh-CN': usageZhCN, 'zh-TW': zhTW.usageZhTW })
