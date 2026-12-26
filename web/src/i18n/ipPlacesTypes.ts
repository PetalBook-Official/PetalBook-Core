// The shape of the words of the places of addresses (see ipPlaces/): the Chinese ones with their literals widened, so the
// English file must have exactly the same keys.

import type { ipPlacesZhCN } from './ipPlaces/zh-CN.ts'
import type { Widen } from './types.ts'

export type IpPlacesMessages = Widen<typeof ipPlacesZhCN>
