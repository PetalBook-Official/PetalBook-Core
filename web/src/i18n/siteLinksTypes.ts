// The shape of the words of the site's links (see siteLinks/): the Chinese ones with their literals widened, so the
// English file must have exactly the same keys.

import type { siteLinksZhCN } from './siteLinks/zh-CN.ts'
import type { Widen } from './types.ts'

export type SiteLinksMessages = Widen<typeof siteLinksZhCN>
