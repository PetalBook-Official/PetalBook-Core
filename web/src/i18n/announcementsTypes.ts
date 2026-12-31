// The shape of the announcements' words (see announcements/): the Chinese ones with their literals widened, so the
// English file must have exactly the same keys.
import type { announcementsZhCN } from './announcements/zh-CN.ts'
import type { Widen } from './types.ts'

export type AnnouncementMessages = Widen<typeof announcementsZhCN>
