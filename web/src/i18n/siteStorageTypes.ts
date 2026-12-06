// The shape of the words of the site's storage organisation (see siteStorage/): the Chinese ones with their literals
// widened, so the English file must have exactly the same keys.

import type { siteStorageZhCN } from './siteStorage/zh-CN.ts'
import type { Widen } from './types.ts'

export type SiteStorageMessages = Widen<typeof siteStorageZhCN>
