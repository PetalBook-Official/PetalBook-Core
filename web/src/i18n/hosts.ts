// The words of an organization's own addresses, in the language of the page. Imported only by the administration,
// which loads on demand.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { hostsEn } from './hosts/en-US.ts'
import { hostsZhCN } from './hosts/zh-CN.ts'
import type { HostsMessages } from './hostsTypes.ts'

export type { HostsMessages }
export const thost: HostsMessages = pick({ 'en-US': hostsEn, 'zh-CN': hostsZhCN, 'zh-TW': zhTW.hostsZhTW })
