// Moving several of one's own spaces to one's own repositories (docs/api.md, "Moving several spaces to one's own
// repositories"): the spaces that could move, the start of their moves, how far they are and the canceling of one that
// waits. Not there in single-user mode (404).
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query'
import { HOME_TENANT, runInTenant } from '@/lib/currentTenant'
import { mainClientOf } from '@/lib/tenantClient'
import { ApiError, enc, request } from './client'
import { keys } from './hooks'
import type {
  OwnMoveList,
  OwnMovesParams,
  OwnMovesSummary,
  OwnSpaceList,
  OwnSpacesParams,
  StartOwnMoves,
  StartedOwnMoves,
} from './types'
export type {
  MoveRepository,
  OwnMove,
  OwnMoveList,
  OwnMoveState,
  OwnMoveStep,
  OwnMoveTarget,
  OwnMovesParams,
  OwnMovesSummary,
  OwnSpace,
  OwnSpaceList,
  OwnSpaceName,
  OwnSpacesParams,
  OwnSpacesSummary,
  SkippedMove,
  SkippedMoveCode,
  StartOwnMoves,
  StartedOwnMoves,
  TooLargeFile,
} from './types'

const spacesPath = '/account/storage/spaces'
const movesPath = '/account/storage/moves'
const query = (o: Record<string, string | number | boolean | undefined>) => {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined || v === '' || v === false) continue
    q.set(k, v === true ? '1' : String(v))
  }
  const s = q.toString()
  return s ? `?${s}` : ''
}

export const ownMovesApi = {
  spaces: (p: OwnSpacesParams = {}, signal?: AbortSignal) =>
    request<OwnSpaceList>(`${spacesPath}${query({ ...p })}`, { signal }),
  // As the personal home, whose spaces and accounts these are.
  start: (input: StartOwnMoves) =>
    runInTenant(HOME_TENANT, () => request<StartedOwnMoves>(movesPath, { method: 'POST', body: input })),
  moves: (p: OwnMovesParams = {}, signal?: AbortSignal) =>
    request<OwnMoveList>(`${movesPath}${query({ ...p })}`, { signal }),
  // Only one that waits (409 conflict when it runs or ended).
  cancel: (space: string) => request<void>(`${movesPath}/${enc(space)}`, { method: 'DELETE' }),
}

export const OWN_MOVES_PAGE_SIZE = 50
export const ownSpacesKey = ['account', 'storage', 'spaces'] as const
export const ownMovesKey = ['account', 'storage', 'moves'] as const

// How often the moves are asked about while some run or wait (a setting so tests need not wait).
export const ownMovesPollMs = { value: 3000 }

// Whether the moves are still going on.
export const ownMovesActive = (s: OwnMovesSummary | null | undefined) => !!s && s.running + s.waiting > 0

export function useOwnSpaces(params: Omit<OwnSpacesParams, 'cursor' | 'limit'>, enabled = true) {
  return useInfiniteQuery({
    queryKey: [...ownSpacesKey, JSON.stringify(params)],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      ownMovesApi.spaces({ ...params, cursor: pageParam || undefined, limit: OWN_MOVES_PAGE_SIZE }, signal),
    getNextPageParam: (last) => last.next || undefined,
    enabled,
    staleTime: 10_000,
  })
}

// A refusal is not asked again: it would answer the same.
const refused = (e: unknown) => e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 429

const activeKey = [...ownMovesKey, 'active'] as const

// When the last move ends, what could move, the spaces and the session (its `storageDue`) are read again.
function noteMoves(qc: QueryClient, summary: OwnMovesSummary | null) {
  const active = ownMovesActive(summary)
  if (qc.getQueryData(activeKey) === true && !active) {
    void qc.invalidateQueries({ queryKey: ownSpacesKey })
    void qc.invalidateQueries({ queryKey: keys.spaces })
    void mainClientOf(qc).invalidateQueries({ queryKey: keys.session })
  }
  qc.setQueryData(activeKey, active)
}

const countsOf = (s: OwnMovesSummary | null | undefined) =>
  s ? [s.total, s.done, s.failed, s.cancelled, s.running, s.waiting].join() : ''

// Asked again every few seconds while a move runs or waits, and no longer once none does: the summary with the first
// page. The further pages that are loaded are asked again only when the summary's counts change.
export function useOwnMoves(params: Omit<OwnMovesParams, 'cursor' | 'limit'> = {}, enabled = true) {
  const qc = useQueryClient()
  const listKey = [...ownMovesKey, 'list', JSON.stringify(params)]
  const read = (cursor: string, signal: AbortSignal) =>
    ownMovesApi.moves({ ...params, cursor: cursor || undefined, limit: OWN_MOVES_PAGE_SIZE }, signal)
  const list = useInfiniteQuery({
    queryKey: listKey,
    initialPageParam: '',
    queryFn: async ({ pageParam, signal }) => {
      const page = await read(pageParam, signal)
      noteMoves(qc, page.summary)
      return page
    },
    getNextPageParam: (last) => last.next || undefined,
    enabled,
    staleTime: 0,
    refetchOnWindowFocus: true,
  })
  useQuery({
    queryKey: [...ownMovesKey, 'first', JSON.stringify(params)],
    queryFn: async ({ signal }) => {
      const first = await read('', signal)
      const had = qc.getQueryData<InfiniteData<OwnMoveList, string>>(listKey)
      if (!had) return first
      const pages = [first]
      const pageParams = ['']
      if (countsOf(had.pages[0].summary) !== countsOf(first.summary)) {
        let next = first.next
        while (next && pages.length < had.pages.length) {
          pageParams.push(next)
          const page = await read(next, signal)
          pages.push(page)
          next = page.next
        }
      } else {
        pages.push(...had.pages.slice(1))
        pageParams.push(...had.pageParams.slice(1))
      }
      qc.setQueryData<InfiniteData<OwnMoveList, string>>(listKey, { pages, pageParams })
      noteMoves(qc, first.summary)
      return first
    },
    enabled: enabled && ownMovesActive(list.data?.pages[0]?.summary),
    initialData: () => list.data?.pages[0],
    staleTime: () => ownMovesPollMs.value,
    refetchInterval: (q) => (refused(q.state.error) ? false : ownMovesPollMs.value),
  })
  return list
}

export function useStartOwnMoves() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: StartOwnMoves) => ownMovesApi.start(input),
    onSuccess: () =>
      Promise.all([qc.invalidateQueries({ queryKey: ownMovesKey }), qc.invalidateQueries({ queryKey: ownSpacesKey })]),
  })
}

export function useCancelOwnMove() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (space: string) => ownMovesApi.cancel(space),
    // Also after a refusal: the move has begun or ended meanwhile.
    onSettled: () => qc.invalidateQueries({ queryKey: ownMovesKey }),
  })
}
