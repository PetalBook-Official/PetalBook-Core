import { MutationCache, QueryCache, QueryClient, type QueryFunctionContext } from '@tanstack/react-query'
import { bindPerson, runAs } from './currentPerson'
import { bindTenant, runInTenant } from './currentTenant'
import { watchQueries } from './connectionWatch'
import { followAnswers } from './lastAnswers'
import { refreshFeaturesOnRefusal } from './features'

// One QueryClient for each organization the person acts in (docs/api.md, "The current organization"): what the app has
// read in one organization is never shown in another, whatever the tab does in between, because the cache it is in
// belongs to the organization, as the console's belongs to its scope (lib/scopedClient). Switching organizations swaps
// the client under the app; going back finds what the first visit read (and reads it again, as any returning page).
//
// The session is the exception: it is the person's, one for the tab, kept by the site's own client (`main`). Reading it
// goes there (mainClientOf), and so do the writes and refreshes a component makes through the organization's client
// (signing out, a new passkey, a changed name), so nothing about who is signed in lives in two places.

const mainOf = new WeakMap<QueryClient, QueryClient>()

// The client that holds the session for qc: the site's client when qc is an organization's, else qc itself.
export const mainClientOf = (qc: QueryClient): QueryClient => mainOf.get(qc) ?? qc

const isSession = (key: readonly unknown[] | undefined) => key?.[0] === 'session'

// The organization a client reads in, and the person it was made for (none: not an organization's client).
const madeFor = new WeakMap<QueryClient, { tenant: string; who: string | null }>()
export const tenantOfClient = (qc: QueryClient): string | undefined => madeFor.get(qc)?.tenant

// view is another way to hold qc (lib/readingClient): it has qc's session, organization and person.
export function standFor(view: QueryClient, qc: QueryClient): void {
  mainOf.set(view, mainClientOf(qc))
  const of = madeFor.get(qc)
  if (of) madeFor.set(view, of)
}

// Calls fn as a query of qc runs: for its organization and its person. Any other client's is fn alone.
export function runFor<T>(qc: QueryClient, fn: () => T, signal?: AbortSignal): T {
  const of = madeFor.get(qc)
  if (!of) return fn()
  const inTenant = () => runInTenant(of.tenant, fn, signal)
  return of.who ? runAs(of.who, inTenant, signal) : inTenant()
}

// Notes that requests made with signal are made as qc's are.
export function bindFor(qc: QueryClient, signal: AbortSignal): void {
  const of = madeFor.get(qc)
  if (!of) return
  bindTenant(signal, of.tenant)
  if (of.who) bindPerson(signal, of.who)
}

type AnyFn = (...args: never[]) => unknown

// The query and mutation functions of an organization's client run for the organization (lib/currentTenant) and its
// person (lib/currentPerson): every request they make, before their first await and after it with the query's abort
// signal, carries the one and is bound to the other, whatever the tab moved to meanwhile (a refetch, a retry, a write
// that ends after a switch, the next of a row of writes). The same wrapper for the same function, so
// that options compare equal, and never one wrapper in another.
function forTenant(client: QueryClient) {
  const wrapped = new WeakMap<AnyFn, AnyFn>()
  const ours = new WeakSet<AnyFn>()
  const wrap = <F extends AnyFn>(fn: F, make: (fn: F) => F): F => {
    if (ours.has(fn)) return fn
    let w = wrapped.get(fn) as F | undefined
    if (!w) {
      w = make(fn)
      wrapped.set(fn, w)
      ours.add(w)
    }
    return w
  }
  // The query's signal is read lazily (a query whose function never reads it is not canceled when no one watches it
  // any more), so it is bound when the function reads it.
  const context = <C extends object>(ctx: C): C => {
    const { signal, ...rest } = Object.getOwnPropertyDescriptors(ctx) as Record<string, PropertyDescriptor>
    const out = Object.defineProperties({}, rest) as C
    if (signal)
      Object.defineProperty(out, 'signal', {
        enumerable: true,
        get: () => {
          const s = (ctx as { signal: AbortSignal }).signal
          bindFor(client, s)
          return s
        },
      })
    return out
  }
  const defaultQuery = client.defaultQueryOptions.bind(client)
  client.defaultQueryOptions = ((options: Parameters<typeof defaultQuery>[0]) => {
    const o = defaultQuery(options)
    const fn = o.queryFn
    if (typeof fn === 'function')
      o.queryFn = wrap(
        fn as AnyFn,
        (f) =>
          ((ctx: QueryFunctionContext) =>
            runFor(client, () =>
              (f as unknown as (c: QueryFunctionContext) => unknown)(context(ctx)),
            )) as unknown as typeof f,
      ) as typeof fn
    return o
  }) as typeof client.defaultQueryOptions
  const defaultMutation = client.defaultMutationOptions.bind(client)
  client.defaultMutationOptions = ((options: Parameters<typeof defaultMutation>[0]) => {
    const o = defaultMutation(options)
    const fn = o.mutationFn
    if (typeof fn === 'function')
      o.mutationFn = wrap(
        fn as AnyFn,
        (f) =>
          ((...args: unknown[]) =>
            runFor(client, () => (f as (...a: unknown[]) => unknown)(...args))) as unknown as typeof f,
      ) as typeof fn
    return o
  }) as typeof client.defaultMutationOptions
}

let owner: { main: QueryClient; who: string | null } | null = null
const made = new Map<string, QueryClient>()
// The client the app is under now, for what is not a component (the handlers of the API client's events).
let active: QueryClient | null = null

export const activeTenantClient = (): QueryClient | null => active

// The client of an organization that has one (none for no organization), whichever the app is under.
export const clientOfTenant = (tenant: string | null): QueryClient | undefined =>
  tenant === null ? undefined : made.get(tenant)

// The QueryClient of tenant's cache for the site's client `main`: the same one while the same person looks at the same
// tenant. A different person starts over.
export function tenantClient(main: QueryClient, who: string | null, tenant: string): QueryClient {
  if (!owner || owner.main !== main || owner.who !== who) {
    made.clear()
    owner = { main, who }
  }
  const prev = made.get(tenant)
  if (prev) {
    active = prev
    return prev
  }
  const client = new QueryClient({
    defaultOptions: main.getDefaultOptions(),
    // A feature switched off while the page is open is noticed from a refusal, as in the site's client.
    queryCache: new QueryCache({ onError: (e) => refreshFeaturesOnRefusal(client, e) }),
    mutationCache: new MutationCache({ onError: (e) => refreshFeaturesOnRefusal(client, e) }),
  })
  watchQueries(client)
  followAnswers(client, who, tenant)
  mainOf.set(client, main)
  madeFor.set(client, { tenant, who })
  forTenant(client)

  const getQueryData = client.getQueryData.bind(client)
  client.getQueryData = ((key: readonly unknown[], ...rest: unknown[]) =>
    isSession(key)
      ? (main.getQueryData as (...a: unknown[]) => unknown)(key, ...rest)
      : (getQueryData as (...a: unknown[]) => unknown)(key, ...rest)) as typeof client.getQueryData
  const setQueryData = client.setQueryData.bind(client)
  client.setQueryData = ((key: readonly unknown[], ...rest: unknown[]) =>
    isSession(key)
      ? (main.setQueryData as (...a: unknown[]) => unknown)(key, ...rest)
      : (setQueryData as (...a: unknown[]) => unknown)(key, ...rest)) as typeof client.setQueryData
  const invalidate = client.invalidateQueries.bind(client)
  client.invalidateQueries = ((filters?: { queryKey?: readonly unknown[] }, ...rest: unknown[]) =>
    isSession(filters?.queryKey)
      ? (main.invalidateQueries as (...a: unknown[]) => unknown)(filters, ...rest)
      : (invalidate as (...a: unknown[]) => unknown)(filters, ...rest)) as typeof client.invalidateQueries

  made.set(tenant, client)
  active = client
  return client
}

// The site's client and every organization's: for a change that any of them may show.
export const appClients = (): QueryClient[] => (owner ? [owner.main, ...made.values()] : [])

// The person signed out (or another signed in): every organization's cache is dropped.
export function forgetTenantClients(): void {
  made.clear()
  owner = null
  active = null
}
