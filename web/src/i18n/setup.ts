// What each setup guide says, step by step (components/guide/Guide.tsx is the stepper they all use): the connections
// of an account and of a space, and the administrators' own.

import { setupEn } from './setup/en-US.ts'
import { setupZhCN } from './setup/zh-CN.ts'
import type { SetupMessages } from './setupTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { SetupMessages }
export const tsg: SetupMessages = pick({ 'en-US': setupEn, 'zh-CN': setupZhCN, 'zh-TW': zhTW.setupZhTW })
