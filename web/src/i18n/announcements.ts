// The words of the site's announcements (docs/api.md, "Announcements"): the bar, the dialog that shows one, and the
// administration's list, editor, preview and confirmation.
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { announcementsEn } from './announcements/en-US.ts'
import { announcementsZhCN } from './announcements/zh-CN.ts'
import type { AnnouncementMessages } from './announcementsTypes.ts'

export type { AnnouncementMessages }
export const tan: AnnouncementMessages = pick({
  'en-US': announcementsEn,
  'zh-CN': announcementsZhCN,
  'zh-TW': zhTW.announcementsZhTW,
})
