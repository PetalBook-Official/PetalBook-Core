import { useEffect, useRef, useState } from 'react'
import { Navigate } from 'react-router'
import { toast } from 'sonner'
import { api, ApiError } from '@/api/client'
import { AuthFallback } from '@/components/auth/AuthFallback'
import { hostNav } from '@/lib/orgHost'
import { t } from '@/i18n'

// The sign-in page that an organization's own host sent the person to (for a passkey, which is the app host's) comes back
// with `return=<address on the organization's host>`. The session is carried over to that host by a handoff, which opens
// the path of the address once the person has confirmed. Only a host of an organization of the person's is ever taken
// (lib/orgHost `hostReturn`); if the server refuses, the person stays in the app and is told.
export function HostReturn({ back }: { back: { host: string; next: string } }) {
  const started = useRef(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    api
      .handoff(back.host, back.next)
      .then(({ url }) => hostNav.assign(url))
      .catch((e: unknown) => {
        toast.error(e instanceof ApiError && e.message ? e.message : t.tenantSwitcher.handoffFailed)
        setFailed(true)
      })
  }, [back])
  return failed ? <Navigate to="/" replace /> : <AuthFallback />
}
