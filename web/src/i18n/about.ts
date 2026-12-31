// The words of Settings, About.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { aboutEn } from './about/en-US.ts'
import { aboutZhCN } from './about/zh-CN.ts'
import type { AboutMessages } from './aboutTypes.ts'

export type { AboutMessages }
export const tab: AboutMessages = pick({ 'en-US': aboutEn, 'zh-CN': aboutZhCN, 'zh-TW': zhTW.aboutZhTW })
