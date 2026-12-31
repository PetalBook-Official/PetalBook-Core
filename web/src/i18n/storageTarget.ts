// The words of an organization's storage target, in the language of the page. Imported only by the administration,
// which loads on demand.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { storageTargetEn } from './storageTarget/en-US.ts'
import { storageTargetZhCN } from './storageTarget/zh-CN.ts'
import type { StorageTargetMessages } from './storageTargetTypes.ts'

export type { StorageTargetMessages }
export const tst: StorageTargetMessages = pick({
  'en-US': storageTargetEn,
  'zh-CN': storageTargetZhCN,
  'zh-TW': zhTW.storageTargetZhTW,
})
