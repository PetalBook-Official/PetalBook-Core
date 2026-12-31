// The words of an organization's SCIM provisioning, in the language of the page. Imported only by the administration,
// which loads on demand.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { scimEn } from './scim/en-US.ts'
import { scimZhCN } from './scim/zh-CN.ts'
import type { ScimMessages } from './scimTypes.ts'

export type { ScimMessages }
export const tscim: ScimMessages = pick({ 'en-US': scimEn, 'zh-CN': scimZhCN, 'zh-TW': zhTW.scimZhTW })
