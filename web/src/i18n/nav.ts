// The words of the bar at the bottom of a phone and of its page "Me", in the language of the page. The names of the
// entries are not here: they are in lib/navEntries.json, which the apps read too.

import { navEn } from './nav/en-US.ts'
import { navZhCN } from './nav/zh-CN.ts'
import type { NavMessages } from './navTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { NavMessages }
export const tnav: NavMessages = pick({ 'en-US': navEn, 'zh-CN': navZhCN, 'zh-TW': zhTW.navZhTW })
