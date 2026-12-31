// The words of the site storage budget and of what people are told when storage is full, picked in the language of the
// page.

import { pressureEn } from './pressure/en-US.ts'
import { pressureZhCN } from './pressure/zh-CN.ts'
import type { PressureMessages } from './pressureTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { PressureMessages }
export const tp: PressureMessages = pick({
  'en-US': pressureEn as PressureMessages,
  'zh-CN': pressureZhCN,
  'zh-TW': zhTW.pressureZhTW,
})
