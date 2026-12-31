// The words of the tour and the repository guide, in the language of the page.

import { onboardEn } from './onboard/en-US.ts'
import { onboardZhCN } from './onboard/zh-CN.ts'
import type { OnboardMessages } from './onboardTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { OnboardMessages }
export const to: OnboardMessages = pick({ 'en-US': onboardEn, 'zh-CN': onboardZhCN, 'zh-TW': zhTW.onboardZhTW })
