// The words of the site's storage organization, in the language of the page. Imported only by the administration,
// which loads on demand.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { siteStorageEn } from './siteStorage/en-US.ts'
import { siteStorageZhCN } from './siteStorage/zh-CN.ts'
import type { SiteStorageMessages } from './siteStorageTypes.ts'

export type { SiteStorageMessages }
export const tss: SiteStorageMessages = pick({
  'en-US': siteStorageEn,
  'zh-CN': siteStorageZhCN,
  'zh-TW': zhTW.siteStorageZhTW,
})
