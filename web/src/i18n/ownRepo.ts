// The words of repositories of one's own: the site's rule for notes and attachments, who is not done, moving several
// spaces, and another attachment repository. Picked in the language of the page.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { ownRepoEn } from './ownRepo/en-US.ts'
import { ownRepoZhCN } from './ownRepo/zh-CN.ts'
import type { OwnRepoMessages } from './ownRepoTypes.ts'

export type { OwnRepoMessages }
export const tor: OwnRepoMessages = pick({
  'en-US': ownRepoEn,
  'zh-CN': ownRepoZhCN,
  'zh-TW': zhTW.ownRepoZhTW,
})
