// The shape of the words of an organization's SCIM provisioning (see scim/): the Chinese ones with their literals
// widened, so the English file must have exactly the same keys.

import type { scimZhCN } from './scim/zh-CN.ts'
import type { Widen } from './types.ts'

export type ScimMessages = Widen<typeof scimZhCN>
