// The words of the administration's Reports list, in the language of the page. Imported only by the administration,
// which loads on demand.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { reportsAdminEn } from './reportsAdmin/en-US.ts'
import { reportsAdminZhCN } from './reportsAdmin/zh-CN.ts'
import type { ReportsAdminMessages } from './reportsAdminTypes.ts'

export type { ReportsAdminMessages }
export const tra: ReportsAdminMessages = pick({
  'en-US': reportsAdminEn,
  'zh-CN': reportsAdminZhCN,
  'zh-TW': zhTW.reportsAdminZhTW,
})
