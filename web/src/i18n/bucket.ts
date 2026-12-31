// The words of the site's attachment bucket, in the language of the page. Imported only by the administration, which
// loads on demand.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { bucketEn } from './bucket/en-US.ts'
import { bucketZhCN } from './bucket/zh-CN.ts'
import type { BucketMessages } from './bucketTypes.ts'

export type { BucketMessages }
export const tb: BucketMessages = pick({ 'en-US': bucketEn, 'zh-CN': bucketZhCN, 'zh-TW': zhTW.bucketZhTW })
