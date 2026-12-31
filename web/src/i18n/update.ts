// The words of an app's own updates (lib/appUpdate), on a computer and on a phone: none names a window or a computer.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { updateEn } from './update/en-US.ts'
import { updateZhCN } from './update/zh-CN.ts'
import type { UpdateMessages } from './updateTypes.ts'

export type { UpdateMessages }
export const tup: UpdateMessages = pick({ 'en-US': updateEn, 'zh-CN': updateZhCN, 'zh-TW': zhTW.updateZhTW })
