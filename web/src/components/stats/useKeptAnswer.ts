import { useState } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'

// The last answer that was read stays on the page when the next one, or reading it again, fails.
export function useKeptAnswer<T>(query: UseQueryResult<T>) {
  const [kept, setKept] = useState<{ data: T; at: number }>()
  const fresh = query.isPlaceholderData ? undefined : query.data
  if (fresh !== undefined && (fresh !== kept?.data || query.dataUpdatedAt !== kept.at))
    setKept({ data: fresh, at: query.dataUpdatedAt })
  // Why the last try failed, said until the next one has its answer.
  const [failure, setFailure] = useState('')
  const failed = query.isError ? (query.error as Error).message : query.isFetching ? failure : ''
  if (failed !== failure) setFailure(failed)
  const data = query.data ?? kept?.data
  // What is on show is not the answer to what is asked: the next one is on its way, or could not be read.
  const stale = data !== undefined && (query.isPlaceholderData || query.data === undefined)
  return {
    data,
    readAt: kept?.at,
    stale,
    failed,
    dimmed: `transition-opacity duration-fast ${stale ? 'opacity-60' : ''}`,
  }
}
