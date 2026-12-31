import { useSyncExternalStore } from 'react'
import { deviceCopies, type Copies } from '@/lib/deviceCopies'

/** What an app keeps on this device; nothing is `on` where there is no engine that writes. */
export const useCopies = (): Copies => useSyncExternalStore(deviceCopies.subscribe, deviceCopies.get)
