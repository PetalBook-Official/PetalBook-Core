// Addresses to give to another person (a link to copy, an address to register elsewhere). This is the one place that
// builds them: an app's page is at petalbook://app or the engine's local address, which nobody else can open, so the
// page's own address is used only in a browser, where it is the server's. Elsewhere it is the server's public address
// (GET /api/meta, publicUrl), on the organization's own host when the tab acts in one that has it: what a browser would
// be on. The engine and a server without --public-url have none, and then there is no link to give.
// A lint rule keeps the page's address out of other code (eslint.config.js).

import { useQuery } from '@tanstack/react-query'
import { api } from '@/api/client'
import { useSession } from '@/api/hooks'
import { currentTenantId } from '@/lib/currentTenant'
import { inShell } from '@/lib/shell'

// A browser on the server itself: the page's own address is the public one.
export const pageIsServed = (): boolean => !inShell() && /^https?:$/.test(window.location.protocol)

// scheme://host[:port], without a trailing slash. `server` is publicUrl; `orgHost` the host[:port] of the tab's
// organization, which is served in the server's scheme.
export function publicOrigin(server: string | undefined, orgHost?: string): string | null {
  if (pageIsServed()) return window.location.origin
  if (!server) return null
  return orgHost ? `${new URL(server).protocol}//${orgHost}` : server
}

// null while it is being read, and where there is none. A browser asks the server nothing.
export function usePublicOrigin(): string | null {
  const meta = useQuery({
    queryKey: ['meta'],
    queryFn: ({ signal }) => api.meta(signal),
    staleTime: Infinity,
    enabled: !pageIsServed(),
  })
  const tenants = useSession().data?.user?.tenants
  return publicOrigin(meta.data?.publicUrl, tenants?.find((x) => x.id === currentTenantId())?.host)
}

// The address of the page being looked at, for another person; null as for usePublicOrigin.
export function usePublicPageAddress(): string | null {
  const origin = usePublicOrigin()
  if (pageIsServed()) return window.location.href
  const { pathname, search, hash } = window.location
  return origin === null ? null : origin + pathname + search + hash
}
