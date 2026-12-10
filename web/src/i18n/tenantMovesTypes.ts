// The shape of the words of moving spaces and merging organisations (see tenantMoves/): the Chinese ones with their
// literals widened, so the English file must have exactly the same keys.

import type { tenantMovesZhCN } from './tenantMoves/zh-CN.ts'
import type { Widen } from './types.ts'

export type TenantMovesMessages = Widen<typeof tenantMovesZhCN>
