// The words of an organization's email domains, in the language of the page. Imported only by the administration,
// which loads on demand.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { domainsEn } from './domains/en-US.ts'
import { domainsZhCN } from './domains/zh-CN.ts'
import type { DomainsMessages } from './domainsTypes.ts'

export type { DomainsMessages }
export const tdom: DomainsMessages = pick({ 'en-US': domainsEn, 'zh-CN': domainsZhCN, 'zh-TW': zhTW.domainsZhTW })
