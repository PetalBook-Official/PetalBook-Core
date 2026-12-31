// The words of the site's links in the administration, in the language of the page. Imported only by the administration,
// which loads on demand.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { siteLinksEn } from './siteLinks/en-US.ts'
import { siteLinksZhCN } from './siteLinks/zh-CN.ts'
import type { SiteLinksMessages } from './siteLinksTypes.ts'

export type { SiteLinksMessages }
export const tsl: SiteLinksMessages = pick({
  'en-US': siteLinksEn,
  'zh-CN': siteLinksZhCN,
  'zh-TW': zhTW.siteLinksZhTW,
})
