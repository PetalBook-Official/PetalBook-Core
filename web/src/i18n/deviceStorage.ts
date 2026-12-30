// The words of Settings, Storage.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { deviceStorageEn } from './deviceStorage/en-US.ts'
import { deviceStorageZhCN } from './deviceStorage/zh-CN.ts'
import type { DeviceStorageMessages } from './deviceStorageTypes.ts'

export type { DeviceStorageMessages }
export const tds: DeviceStorageMessages = pick({
  'en-US': deviceStorageEn,
  'zh-CN': deviceStorageZhCN,
  'zh-TW': zhTW.deviceStorageZhTW,
})
