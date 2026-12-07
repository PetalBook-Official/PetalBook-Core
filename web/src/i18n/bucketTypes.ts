// The shape of the words of the site's attachment bucket (see bucket/): the Chinese ones with their literals widened,
// so the English file must have exactly the same keys.

import type { bucketZhCN } from './bucket/zh-CN.ts'
import type { Widen } from './types.ts'

export type BucketMessages = Widen<typeof bucketZhCN>
