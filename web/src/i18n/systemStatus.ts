// The words of the administration's "System status": the server's queues, the work it does by itself and its background
// jobs, in the language of the page. Imported only by the administration, which loads on demand.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { systemStatusEn } from './systemStatus/en-US.ts'
import { systemStatusZhCN } from './systemStatus/zh-CN.ts'
import type { SystemStatusMessages } from './systemStatusTypes.ts'

export type { SystemStatusMessages }
export const tss: SystemStatusMessages = pick({
  'en-US': systemStatusEn,
  'zh-CN': systemStatusZhCN,
  'zh-TW': zhTW.systemStatusZhTW,
})
