// The words of changing a field or the tags of several pages at once, in the language of the page. Imported only by
// the dialogs, which load on demand: the main bundle does not carry them.

import { bulkEn } from './bulk/en-US.ts'
import { bulkZhCN } from './bulk/zh-CN.ts'
import type { BulkMessages } from './bulkTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { BulkMessages }
export const tbk: BulkMessages = pick({ 'en-US': bulkEn, 'zh-CN': bulkZhCN, 'zh-TW': zhTW.bulkZhTW })
