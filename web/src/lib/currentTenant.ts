// The organization this tab acts in (docs/api.md, "The current organization"). Every request of the app names it in the
// header X-PetalBook-Tenant, and the server checks it against the person's memberships (a tenant that is not theirs is
// a 404, as for one that does not exist). The personal home is the default tenant. The value is the tab's own: two tabs
// may act in two organizations at once, and each has its own cache (lib/tenantClient).
//
// Unset (null) before the session is known and while nobody is signed in: the first read of the session names none,
// and the server answers with the person's last choice (PUT /api/session/tenant). The one who decides the value is
// TenantProvider, which sets it before it renders what makes the requests.

import { runInScope, scopeOfRequest } from './adminScope'
import { currentPersonId, personOfRequest, runAs } from './currentPerson'

export const TENANT_HEADER = 'X-PetalBook-Tenant'
// The personal home's id: the server's default tenant.
export const HOME_TENANT = '0000000000'

let current: string | null = null

export function currentTenantId(): string | null {
  return current
}

// Sets the organization the requests made from now on carry (null: none).
export function adoptCurrentTenantId(id: string | null): void {
  current = id
}

// A request carries the organization it was made for, not the one the tab is in when it is sent or answered: what an
// organization's query client runs (lib/tenantClient) keeps its organization however the tab moves meanwhile. As for the console's scope (lib/adminScope): a function run for an
// organization (runInTenant) makes its requests before its first await for it, and every request made later with the
// abort signal it was given (bindTenant). Anything else (a component's own call) is made for the tab's organization.
const bySignal = new WeakMap<AbortSignal, string>()
let running: string | null = null

// Notes that requests made with signal are made for tenant.
export function bindTenant(signal: AbortSignal, tenant: string): void {
  bySignal.set(signal, tenant)
}

// The organization requests made with signal were bound to, if any.
export const tenantOfSignal = (signal: AbortSignal): string | undefined => bySignal.get(signal)

// Calls fn for tenant: every request it makes at once, and every one made later with `signal`, is made for it.
export function runInTenant<T>(tenant: string, fn: () => T, signal?: AbortSignal): T {
  if (signal) bySignal.set(signal, tenant)
  const prev = running
  running = tenant
  try {
    return fn()
  } finally {
    running = prev
  }
}

// The organization a request is made for, decided when it is made: its signal's, that of the function making it, or
// the tab's (null: none).
export function tenantOfRequest(signal?: AbortSignal | null): string | null {
  return (signal ? bySignal.get(signal) : undefined) ?? running ?? current
}

// A function that goes on sending after an await (a write of several steps) calls this at its start, before its first
// await, and runs each later step with what it gives: the step's requests are made for the organization, in the
// console's scope and for the person that the function was made for, wherever the tab moved meanwhile.
export function keepMadeFor(): <T>(step: () => T) => T {
  const tenant = tenantOfRequest()
  const scope = scopeOfRequest()
  const who = personOfRequest() ?? currentPersonId()
  return (step) => {
    const inTenant = () => (tenant ? runInTenant(tenant, step) : step())
    const inScope = () => (scope ? runInScope(scope, inTenant) : inTenant())
    return who ? runAs(who, inScope) : inScope()
  }
}

// The header of a request made for tenant (none for null).
export function tenantHeaderFor(tenant: string | null): Record<string, string> {
  return tenant ? { [TENANT_HEADER]: tenant } : {}
}
