import { useEffect, useState } from 'react'

// For a panel that is drawn only while it is wanted: it stays drawn for `ms` after it stops being wanted, with
// `leaving` true, so that its exit animation can run before it is removed.
export function usePresence(wanted: boolean, ms = 150) {
  const [mounted, setMounted] = useState(wanted)
  if (wanted && !mounted) setMounted(true)
  useEffect(() => {
    if (wanted) return
    const timer = setTimeout(() => setMounted(false), ms)
    return () => clearTimeout(timer)
  }, [wanted, ms])
  return { mounted: wanted || mounted, leaving: !wanted }
}
