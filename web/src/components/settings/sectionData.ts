import { pushApi, pushKeys } from '@/api/push'
import type { QueryClient, QueryFunction, QueryKey } from '@tanstack/react-query'
import { ACCOUNT_DELETION_KEY, accountDeletionApi } from '@/api/accountDeletion'
import { blocksApi, blocksKey } from '@/api/blocks'
import { api, spaceApi } from '@/api/client'
import { dailyPrefsQuery, keys, remoteQuery } from '@/api/hooks'
import { MY_EXPORTS_KEY } from '@/api/myExports'
import { joinableKey, orgApi } from '@/api/organizations'
import type { SessionInfo } from '@/api/types'
import { hasStorageParts, type SectionId } from './sections'

// What each section reads first, so it can be asked for as its entry is pointed at: under the sections' own keys, and
// taken as fresh for as long as they take it. What is left out (the features, the providers, which are never kept) is
// asked when the page is opened, and waited for like the rest (components/ui/page-gate).

type Read = [QueryKey, QueryFunction<unknown>, number?]
const FRESH = 15_000

function reads(id: SectionId, space: string, cloud: boolean): Read[] {
  const s = () => spaceApi(space)
  const account: Read = [keys.account, ({ signal }) => api.account(signal), Infinity]
  const connections: Read = [keys.connections, ({ signal }) => api.connections(signal)]
  const exports: Read = [MY_EXPORTS_KEY, ({ signal }) => api.myExports(signal), 5_000]
  const types: Read = [keys.types(space), ({ signal }) => s().types(signal)]
  const tree: Read = [keys.tree(space), ({ signal }) => s().tree(signal)]
  switch (id) {
    case 'profile':
      return [
        account,
        connections,
        exports,
        [ACCOUNT_DELETION_KEY, ({ signal }) => accountDeletionApi.plan(signal), 5_000],
      ]
    case 'security':
      return [account, [[...keys.account, 'sessions'], ({ signal }) => api.accountSessions(signal)]]
    case 'blocked':
      return [[blocksKey, ({ signal }) => blocksApi.list(signal), 5_000]]
    // What is on this device is asked when the page is opened.
    case 'storage':
      return cloud
        ? [
            [keys.accountUsage, ({ signal }) => api.accountUsage(signal), 60_000],
            [keys.accountUsageSpaces, ({ signal }) => api.accountUsageSpaces(signal), 60_000],
          ]
        : []
    case 'tokens':
      return [
        [keys.tokens, ({ signal }) => api.tokens(signal)],
        [keys.grants, ({ signal }) => api.grants(signal)],
      ]
    case 'connections':
      return [connections]
    case 'organizations':
      return [[joinableKey, ({ signal }) => orgApi.joinable(signal), 5_000]]
    case 'groups':
      return [account]
    case 'general':
      return [[keys.remote(space), remoteQuery(space), 10_000]]
    case 'types':
      return [types, tree]
    case 'templates':
      return [[keys.templates(space), ({ signal }) => s().templates(signal)], types, tree]
    case 'home':
      return [
        [keys.dailySettings(space), ({ signal }) => s().dailySettings(signal)],
        [keys.dailyPrefs(space), dailyPrefsQuery(space)],
        [keys.tags(space), ({ signal }) => s().tags(signal)],
        types,
        tree,
      ]
    case 'members':
      return [[keys.members(space), ({ signal }) => s().members(signal), 10_000]]
    case 'sync':
      return [[keys.remote(space), remoteQuery(space), 10_000]]
    case 'publishing':
      return [[['space', space, 'publishing'], ({ signal }) => s().publishing('', signal)]]
    case 'import':
      return [exports]
    case 'about':
      return [[['meta'], ({ signal }) => api.meta(signal), Infinity]]
    case 'preferences':
      return []
    case 'notifications':
      return cloud ? [[pushKeys.prefs, ({ signal }) => pushApi.prefs(signal)]] : []
  }
}

// A read that fails says nothing: the section asks again when it is opened.
export function readSection(qc: QueryClient, id: SectionId, space: string): void {
  const session = qc.getQueryData<SessionInfo>(['session'])
  const cloud = hasStorageParts({ mode: session?.mode, signedIn: !!session?.user }).cloud
  for (const [queryKey, queryFn, staleTime = FRESH] of reads(id, space, cloud)) {
    void qc.prefetchQuery({ queryKey, queryFn, staleTime, retry: false })
  }
}
