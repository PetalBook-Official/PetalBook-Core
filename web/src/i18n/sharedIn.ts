// The words of saving what another app shared (docs/design/apps.md §7.11), in the language of the page.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { sharedInEn } from './sharedIn/en-US.ts'
import { sharedInZhCN } from './sharedIn/zh-CN.ts'
import type { SharedInMessages } from './sharedInTypes.ts'

export type { SharedInMessages }
export const tsi: SharedInMessages = pick({ 'en-US': sharedInEn, 'zh-CN': sharedInZhCN, 'zh-TW': zhTW.sharedInZhTW })
