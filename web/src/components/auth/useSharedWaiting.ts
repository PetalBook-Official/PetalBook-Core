// Whether something another app shared waits on this device, for the line of the sign-in page. Only that it does: whose
// it is and what it says are for after the sign-in.

import { useEffect, useState } from 'react'
import { listShared, onShareWaiting, receivesShared } from '@/lib/shell'

export function useSharedWaiting(): boolean {
  const [some, setSome] = useState(false)
  useEffect(() => {
    if (!receivesShared()) return
    let over = false
    const look = () => void listShared().then((items) => !over && items !== null && setSome(items.length > 0))
    look()
    const off = onShareWaiting(look)
    return () => {
      over = true
      off?.()
    }
  }, [])
  return some
}
