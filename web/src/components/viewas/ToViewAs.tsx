import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { PageFallback } from '@/components/common'

// `/as/<id>` reached inside the app (the console opens it in a new tab, where it is read before the app starts): a load
// of the address, with its query (`?back=`, where leaving goes), lets that happen.
export function ToViewAs({ go = (to: string) => window.location.replace(to) }: { go?: (to: string) => void }) {
  const { pathname, search } = useLocation()
  useEffect(() => go(pathname + search), [go, pathname, search])
  return <PageFallback />
}
