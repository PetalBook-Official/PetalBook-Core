// The words of tenants and layered settings, in the language of the page: the administration's Tenants and
// Settings pages and the administrator kind on a user.

import { tenantsEn } from './tenants/en-US.ts'
import { tenantsZhCN } from './tenants/zh-CN.ts'
import type { TenantsMessages } from './tenantsTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { TenantsMessages }
export const tt: TenantsMessages = pick({ 'en-US': tenantsEn, 'zh-CN': tenantsZhCN, 'zh-TW': zhTW.tenantsZhTW })
