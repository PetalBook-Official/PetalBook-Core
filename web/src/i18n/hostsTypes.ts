// The shape of the words of an organisation's own addresses (see hosts/): the Chinese ones with their literals
// widened, so the English file must have exactly the same keys.

import type { hostsZhCN } from './hosts/zh-CN.ts'
import type { Widen } from './types.ts'

export type HostsMessages = Widen<typeof hostsZhCN>
