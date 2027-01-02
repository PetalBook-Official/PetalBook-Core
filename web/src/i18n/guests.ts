// The words of editing a page without an account (docs/api.md, "Editing without signing in"): for the guest, for those
// who can edit the page, and for the site's administrators.

import { pick } from './current.ts'
import { guestsEn } from './guests/en-US.ts'
import { guestsZhCN } from './guests/zh-CN.ts'
import type { GuestsMessages } from './guestsTypes.ts'
import { zhTW } from './zhTW.ts'

export type { GuestsMessages }
export const tgu: GuestsMessages = pick({ 'en-US': guestsEn, 'zh-CN': guestsZhCN, 'zh-TW': zhTW.guestsZhTW })
