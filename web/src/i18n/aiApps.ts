// The words of AI apps and tokens, in the language of the page: the administration's "AI and connected apps", a space's
// row, a person's "Apps and tokens" and the consent page. Imported only by those, which load on demand.

import { aiAppsEn } from './aiApps/en-US.ts'
import { aiAppsZhCN } from './aiApps/zh-CN.ts'
import type { AIAppsMessages } from './aiAppsTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { AIAppsMessages }
export const tai: AIAppsMessages = pick({ 'en-US': aiAppsEn, 'zh-CN': aiAppsZhCN, 'zh-TW': zhTW.aiAppsZhTW })
