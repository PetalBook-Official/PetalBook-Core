import { useQuery } from '@tanstack/react-query'
import { pageIsServed, useServerOrigin } from '@/lib/publicAddress'
import { limits } from '@/api/limits'
import { CLIENT_HEADER, clientHeader } from '@/lib/clientInfo'

// Where an MCP client is pointed, and what this server offers it (docs/api.md, "MCP" and "OAuth for MCP clients").
//
// The server does not put its public address in any /api answer. The address a client needs is the one in its own
// discovery document, `GET /.well-known/oauth-protected-resource/mcp`: `resource` is the configured public address
// plus `/mcp`, and the document is there exactly when there is an authorization server (accounts mode with a public
// address, MCP on). Without it the server has no configured address, and the address of this page is the best there is
// (`configured` is then false, and the page says so). An app's page does not get the document: its address is made from
// the server's public one (lib/publicAddress).
//
// Whether /mcp is served at all is asked of /mcp itself: `GET` is answered 405 (Allow: POST) before any credential is
// looked at whenever it is served, and 404 when it is switched off or the server (the local engine) has none.

export interface McpEndpoint {
  // Still being asked: nothing of the guide is known yet.
  pending: boolean
  // The server serves /mcp.
  served: boolean
  // The address of /mcp to give a client.
  address: string
  // The address is the server's configured public address (and not taken from this page).
  configured: boolean
  // There is an authorization server: a client can be connected by signing in.
  oauth: boolean
}

// These two are not under /api: they end after a read's time as well.
function within(signal: AbortSignal): AbortSignal {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), limits.read)
  signal.addEventListener('abort', () => {
    clearTimeout(timer)
    ctl.abort()
  })
  return ctl.signal
}

async function discover(signal: AbortSignal): Promise<string | null> {
  const r = await fetch('/.well-known/oauth-protected-resource/mcp', {
    signal: within(signal),
    headers: { Accept: 'application/json', [CLIENT_HEADER]: clientHeader() },
  })
  if (!r.ok) return null
  const doc = (await r.json().catch(() => null)) as { resource?: unknown } | null
  if (typeof doc?.resource !== 'string') return null
  try {
    const u = new URL(doc.resource)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null
  } catch {
    return null
  }
}

async function served(signal: AbortSignal): Promise<boolean> {
  const r = await fetch('/mcp', {
    method: 'GET',
    signal: within(signal),
    cache: 'no-store',
    headers: { [CLIENT_HEADER]: clientHeader() },
  })
  return r.status === 405
}

// `enabled` is false where there is nothing to ask (not accounts mode, MCP off for the person).
export function useMcpEndpoint(enabled: boolean): McpEndpoint {
  const found = useQuery({
    queryKey: ['mcp', 'discovery'],
    queryFn: ({ signal }) => discover(signal).catch(() => null),
    enabled,
    staleTime: 60_000,
  })
  const on = useQuery({
    queryKey: ['mcp', 'served'],
    queryFn: ({ signal }) => served(signal).catch(() => false),
    enabled,
    staleTime: 60_000,
  })
  const origin = useServerOrigin()
  const configured = found.data ?? null
  return {
    pending: enabled && (found.isPending || on.isPending),
    served: on.data === true,
    address: configured ?? `${origin ?? ''}/mcp`,
    configured: configured !== null || (!pageIsServed() && !!origin),
    oauth: configured !== null,
  }
}
