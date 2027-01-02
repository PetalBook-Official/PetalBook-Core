// The words of public pages (docs/api.md, "Public pages"), in the language of the page: the page menu's switch, the
// marker in lists, the space's publishing panel and an administrator's takedown.

import { publishEn } from './publish/en-US.ts'
import { publishZhCN } from './publish/zh-CN.ts'
import type { PublishMessages } from './publishTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { PublishMessages }
export const tp: PublishMessages = pick({ 'en-US': publishEn, 'zh-CN': publishZhCN, 'zh-TW': zhTW.publishZhTW })
