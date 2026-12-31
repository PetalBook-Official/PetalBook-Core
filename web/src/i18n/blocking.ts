// The words of blocking a person and of the invitations to spaces.

import { blockingEn } from './blocking/en-US.ts'
import { blockingZhCN } from './blocking/zh-CN.ts'
import type { BlockingMessages } from './blockingTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { BlockingMessages }
export const tbl: BlockingMessages = pick({ 'en-US': blockingEn, 'zh-CN': blockingZhCN, 'zh-TW': zhTW.blockingZhTW })
