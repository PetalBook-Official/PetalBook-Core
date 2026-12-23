// The shape of the words about clients (see clients/): the Chinese ones with their literals widened.

import type { clientsZhCN } from './clients/zh-CN.ts'
import type { Widen } from './types.ts'

export type ClientsMessages = Widen<typeof clientsZhCN>
