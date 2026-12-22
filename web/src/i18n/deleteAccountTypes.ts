// The shape of the words of deleting one's own account (see deleteAccount/): the Chinese ones with their literals
// widened, so the English file must have exactly the same keys.

import type { deleteAccountZhCN } from './deleteAccount/zh-CN.ts'
import type { Widen } from './types.ts'

export type DeleteAccountMessages = Widen<typeof deleteAccountZhCN>
