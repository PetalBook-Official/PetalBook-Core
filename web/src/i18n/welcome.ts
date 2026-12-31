// The words of the administration's Welcome pages, in the language of the page. Imported only by the administration,
// which loads on demand.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { welcomeEn } from './welcome/en-US.ts'
import { welcomeZhCN } from './welcome/zh-CN.ts'
import type { WelcomeMessages } from './welcomeTypes.ts'

export type { WelcomeMessages }
export const tw: WelcomeMessages = pick({ 'en-US': welcomeEn, 'zh-CN': welcomeZhCN, 'zh-TW': zhTW.welcomeZhTW })
