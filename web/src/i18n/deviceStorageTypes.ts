// The shape of the words of Settings, Storage (see deviceStorage/): the Chinese ones with their literals widened.

import type { deviceStorageZhCN } from './deviceStorage/zh-CN.ts'
import type { Widen } from './types.ts'

export type DeviceStorageMessages = Widen<typeof deviceStorageZhCN>
