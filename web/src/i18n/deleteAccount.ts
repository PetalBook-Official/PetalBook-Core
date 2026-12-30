// The words of deleting one's own account, in the language of the page.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { deleteAccountEn } from './deleteAccount/en-US.ts'
import { deleteAccountZhCN } from './deleteAccount/zh-CN.ts'
import type { DeleteAccountMessages } from './deleteAccountTypes.ts'

export type { DeleteAccountMessages }
export const tda: DeleteAccountMessages = pick({
  'en-US': deleteAccountEn,
  'zh-CN': deleteAccountZhCN,
  'zh-TW': zhTW.deleteAccountZhTW,
})
