// The words of an organisation's own addresses, in the language of the page. Imported only by the administration,
// which loads on demand.

import { lang } from './index.ts'
import { hostsEn } from './hosts/en-US.ts'
import { hostsZhCN } from './hosts/zh-CN.ts'
import type { HostsMessages } from './hostsTypes.ts'

export type { HostsMessages }
export const thost: HostsMessages = lang === 'en' ? hostsEn : hostsZhCN
