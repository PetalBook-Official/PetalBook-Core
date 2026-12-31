// The words of storage management (milestone 3.5): the summary, the lists of people and spaces, the recycle bin,
// deleting a space or a person, bulk actions, exports and the audited view of a space. Picked in the page's language.

import { manageEn } from './manage/en-US.ts'
import { manageZhCN } from './manage/zh-CN.ts'
import type { ManageMessages } from './manageTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { ManageMessages }
export const tg: ManageMessages = pick({
  'en-US': manageEn as ManageMessages,
  'zh-CN': manageZhCN,
  'zh-TW': zhTW.manageZhTW,
})
