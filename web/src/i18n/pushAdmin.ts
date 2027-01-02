// The words of the administration's page for push, in the language of the page.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { pushAdminEn } from './pushAdmin/en-US.ts'
import { pushAdminZhCN } from './pushAdmin/zh-CN.ts'
import type { PushAdminMessages } from './pushAdminTypes.ts'

export type { PushAdminMessages }
export const tpa: PushAdminMessages = pick({
  'en-US': pushAdminEn,
  'zh-CN': pushAdminZhCN,
  'zh-TW': zhTW.pushAdminZhTW,
})
