// The words of the open source licenses, in the language of the page.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { licensesEn } from './licenses/en-US.ts'
import { licensesZhCN } from './licenses/zh-CN.ts'
import type { LicensesMessages } from './licensesTypes.ts'

export type { LicensesMessages }
export const tl: LicensesMessages = pick({ 'en-US': licensesEn, 'zh-CN': licensesZhCN, 'zh-TW': zhTW.licensesZhTW })
