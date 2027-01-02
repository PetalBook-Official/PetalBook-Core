// The administration console's words (the sidebar, the tables, a person's page), in the language of the page. Imported
// only by the administration, which is loaded on demand.

import { consoleEn } from './console/en-US.ts'
import { consoleZhCN } from './console/zh-CN.ts'
import type { ConsoleMessages } from './consoleTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { ConsoleMessages }
export const tc: ConsoleMessages = pick({ 'en-US': consoleEn, 'zh-CN': consoleZhCN, 'zh-TW': zhTW.consoleZhTW })
