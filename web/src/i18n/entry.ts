// The words of the way into an app without an account (docs/design/apps.md §6.8), in the language of the page.

import { byDevice } from './byDevice.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { entryEn } from './entry/en-US.ts'
import { entryZhCN } from './entry/zh-CN.ts'
import type { EntryMessages } from './entryTypes.ts'

export type { EntryMessages }
export const te: EntryMessages = byDevice(pick({ 'en-US': entryEn, 'zh-CN': entryZhCN, 'zh-TW': zhTW.entryZhTW }))
