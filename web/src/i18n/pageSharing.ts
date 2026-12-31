// The texts of sharing one page (docs/api.md, "Sharing one page, and links"): its dialog, the page a link opens, and
// "Shared with me".
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { pageSharingEn } from './pageSharing/en-US.ts'
import { pageSharingZhCN } from './pageSharing/zh-CN.ts'
import type { PageSharingMessages } from './pageSharingTypes.ts'

export type { PageSharingMessages }
export const tps: PageSharingMessages = pick({
  'en-US': pageSharingEn,
  'zh-CN': pageSharingZhCN,
  'zh-TW': zhTW.pageSharingZhTW,
})
