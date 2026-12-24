import type { QueryClient } from '@tanstack/react-query'
import { standInScope } from './scopedClient'
import { standFor } from './tenantClient'

// qc as it is, which also says which queries are read through it: what components under it ask with useQuery and its
// kind, and nothing that is asked anywhere else (components/ui/page-gate). Everything else is qc's own, its caches too,
// and it stands for qc's scope, organization and person.
export function readingClient(qc: QueryClient, onRead: (queryHash: string) => void): QueryClient {
  const view: QueryClient = new Proxy(qc, {
    get(target, key) {
      if (key === 'defaultQueryOptions')
        return (options: Parameters<QueryClient['defaultQueryOptions']>[0]) => {
          const o = target.defaultQueryOptions(options)
          onRead(o.queryHash)
          return o
        }
      // Bound: the client keeps private fields, which a method called on the proxy would not reach.
      const value: unknown = Reflect.get(target, key)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  standFor(view, qc)
  standInScope(view, qc)
  return view
}
