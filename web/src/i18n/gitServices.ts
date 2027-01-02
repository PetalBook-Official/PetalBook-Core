// The words about the Git services a space can be connected to, picked in the language of the page.

import { gitServicesEn } from './gitServices/en-US.ts'
import { gitServicesZhCN } from './gitServices/zh-CN.ts'
import type { GitServicesMessages } from './gitServicesTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { GitServicesMessages }
export const tgs: GitServicesMessages = pick({
  'en-US': gitServicesEn,
  'zh-CN': gitServicesZhCN,
  'zh-TW': zhTW.gitServicesZhTW,
})
