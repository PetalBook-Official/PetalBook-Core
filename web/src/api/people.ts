// Finding people to add, and adding many at once (docs/api.md, "Adding people in batches").

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { enc, request } from './client'
import { keys } from './hooks'
import { tbl } from '@/i18n/blocking'
import { tp } from '@/i18n/people'
import { rowReason } from '@/components/people/inviteRules'
import { useInScope } from '@/lib/scopedClient'

export type { BatchAnswer, BatchRowIn, BatchRowOut, BatchStatus, PersonRef } from './peopleTypes'
import type { BatchAnswer, BatchRowIn, BatchRowOut, PersonRef } from './peopleTypes'
import { MAX_BATCH_ROWS } from './peopleTypes'
export { MAX_BATCH_ROWS }

export const peopleApi = {
  // The people of the caller's own tenant, or of the space or group being managed (its tenant's).
  search: (q: string, signal?: AbortSignal, scope?: PeopleScope) =>
    request<{ people: PersonRef[] }>(
      scope?.space
        ? `/spaces/${enc(scope.space)}/people?q=${enc(q)}&limit=20`
        : `/people?q=${enc(q)}&limit=20${scope?.group ? `&group=${enc(scope.group)}` : ''}`,
      { signal },
    ),
  spaceBatch: (space: string, rows: BatchRowIn[], dryRun: boolean) =>
    request<BatchAnswer>(`/spaces/${enc(space)}/members/batch`, { method: 'POST', body: { rows, dryRun } }),
  groupBatch: (group: string, rows: BatchRowIn[], dryRun: boolean) =>
    request<BatchAnswer>(`/admin/groups/${enc(group)}/members/batch`, { method: 'POST', body: { rows, dryRun } }),
  tenantBatch: (rows: BatchRowIn[], dryRun: boolean, tenant?: string) =>
    request<BatchAnswer>('/admin/members/batch', { method: 'POST', body: { rows, dryRun, tenant } }),
}

// Where a picker searches: a space's dialog of members, a group's dialog, or else the caller's own tenant.
export interface PeopleScope {
  space?: string
  group?: string
}

// The people of the tenant whose username or name matches (two characters at least).
export function usePeopleSearch(q: string, enabled = true, scope?: PeopleScope) {
  const text = q.trim()
  return useQuery({
    queryKey: ['people', 'search', scope?.space ?? '', scope?.group ?? '', text] as const,
    queryFn: ({ signal }) => peopleApi.search(text, signal, scope),
    enabled: enabled && [...text].length >= 2,
    staleTime: 15_000,
    placeholderData: (prev) => prev,
  })
}

// A batch changes what the lists of members, groups, invites and people show.
export function useBatchChanged() {
  const qc = useQueryClient()
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: keys.invites }),
      qc.invalidateQueries({ queryKey: keys.users }),
      qc.invalidateQueries({ queryKey: keys.adminGroups }),
      qc.invalidateQueries({ queryKey: keys.spaces }),
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'space' && q.queryKey[2] === 'members' }),
    ])
}

export type BatchRunner = (rows: BatchRowIn[], dryRun: boolean) => Promise<BatchAnswer>

export function useBatchRunner(run: BatchRunner) {
  const changed = useBatchChanged()
  return useMutation({
    mutationFn: ({ rows, dryRun }: { rows: BatchRowIn[]; dryRun: boolean }) => run(rows, dryRun),
    onSuccess: (a) => (a.dryRun ? undefined : changed()),
  })
}

// A row in one of these states is not a refusal: in, invited, or so already.
const DONE: ReadonlySet<string> = new Set(['ok', 'already_member', 'invited', 'already_invited'])

// What did not go in of a choice: said in words, with the keys of those that did.
export class PickRefusal extends Error {
  readonly done: ReadonlySet<string>
  constructor(message: string, done: ReadonlySet<string>) {
    super(message)
    this.done = done
  }
}

// Up to this many refused are named one by one; more are counted by their reason.
const NAMED = 3

function refusalOf(bad: BatchRowOut[], done: number, invites: boolean): string {
  const why = (r: BatchRowOut) =>
    r.code === 'rate_limited'
      ? tbl.members.hourLimitNow
      : (rowReason(r.code) ?? r.detail ?? tp.status[r.status] ?? r.status)
  if (bad.length <= NAMED) return bad.map((r) => `${r.name || r.user}: ${why(r)}`).join('; ')
  const reasons = new Map<string, number>()
  for (const r of bad) reasons.set(why(r), (reasons.get(why(r)) ?? 0) + 1)
  const not = invites ? tbl.members.notInvited : tp.notAdded
  const went = invites ? tbl.members.sent : tp.addedN
  return [done > 0 ? went(done) : '', ...[...reasons].map(([reason, n]) => not(n, reason)), tp.stillChosen]
    .filter(Boolean)
    .join(' ')
}

// The picker's way of adding: the picked people go in batches no larger than the server takes, and what did not go in
// is told in words (`PickRefusal`). `added` is called when all of them are in, before the lists that show them are read
// again. `invites`: the words are of inviting.
export function usePickRunner(run: BatchRunner, added?: () => void, invites = false) {
  const changed = useBatchChanged()
  const inScope = useInScope()
  return async (picks: { key: string }[], role?: string) => {
    const rows = picks.map((p) => (role ? { user: p.key, role } : { user: p.key }))
    const results: BatchRowOut[] = []
    await inScope(async () => {
      for (let at = 0; at < rows.length; at += MAX_BATCH_ROWS) {
        const part = rows.slice(at, at + MAX_BATCH_ROWS)
        try {
          const answer = await run(part, false)
          results.push(...answer.results.map((r) => ({ ...r, row: r.row + at })))
        } catch (e) {
          // Nothing went: the refusal is the request's own. Else what is left is not added, for that reason.
          if (at === 0) throw e
          const detail = e instanceof Error ? e.message : tp.failed
          results.push(...rows.slice(at).map((r, i) => ({ ...r, row: at + i + 1, status: 'failed' as const, detail })))
          break
        }
      }
    })
    const bad = results.filter((r) => !DONE.has(r.status))
    if (bad.length === 0) added?.()
    await changed()
    if (bad.length === 0) return
    const done = new Set(results.filter((r) => DONE.has(r.status)).map((r) => picks[r.row - 1]?.key ?? r.user))
    throw new PickRefusal(refusalOf(bad, done.size, invites), done)
  }
}
