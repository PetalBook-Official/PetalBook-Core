// A shared page, read and kept up to date (docs/api.md, "Sharing one page, and links"): it asks every `pollAfter` seconds
// whether the page changed. Who can read the space is taken to the page there. A page that can no longer be read is
// taken off the screen.

import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { Navigate } from 'react-router'
import { FileX } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { api, ApiError } from '@/api/client'
import type { SharedPage, SharedRedirect } from '@/api/types'
import { ErrorState } from '@/components/common'
import { PanelSkeleton } from '@/components/skeletons'
import { tps } from '@/i18n/pageSharing'
import { ShareNotice } from './Notice'
import { Proof } from './Proof'
import { SharedBody } from './SharedBody'
import type { SharedAt } from './sharedDoc'

// The page in the app, and nothing else the answer could name.
const inApp = (r: SharedRedirect) => (/^\/s\/[^/\\]+\/p\/[^/\\]+$/.test(r.redirect) ? r.redirect : '/')
const isRedirect = (v: object): v is SharedRedirect => 'redirect' in v
const notThere = (e: unknown) => e instanceof ApiError && e.status === 404
const proofOf = (e: unknown) =>
  e instanceof ApiError && e.status === 403 ? (e.body as { tenant?: string } | undefined)?.tenant : undefined

export function SharedView({
  space,
  page,
  pageHref,
  missing,
  reopen,
  frame = (_, body) => body,
  after,
  titleRef,
}: {
  space: string
  page: string
  pageHref: SharedAt['pageHref']
  // In place of a page that was never there for this reader.
  missing: ReactNode
  // A pass that ran out: opens the link again; false when that is not possible.
  reopen?: () => Promise<boolean>
  // What stands around the page (the bar of the app), given its title.
  frame?: (title: string | null, body: ReactNode) => ReactNode
  // Under the page.
  after?: (page: SharedPage) => ReactNode
  titleRef?: Ref<HTMLHeadingElement>
}) {
  const query = useQuery({
    queryKey: ['shared', 'page', space, page],
    queryFn: ({ signal }) => api.sharedPage(space, page, signal),
    staleTime: Infinity,
    gcTime: 0,
  })
  const data = query.data && !isRedirect(query.data) ? query.data : undefined
  const state = useQuery({
    queryKey: ['shared', 'state', space, page],
    queryFn: ({ signal }) => api.sharedPageState(space, page, signal),
    enabled: !!data,
    gcTime: 0,
    refetchInterval: (q) => {
      const v = q.state.data
      return Math.max(5, v && !isRedirect(v) ? v.pollAfter : 20) * 1000
    },
  })
  const [gone, setGone] = useState(false)
  const lost = notThere(state.error) || (!!data && notThere(query.error))
  const tried = useRef(false)
  const { refetch } = query
  useEffect(() => {
    if (!lost) {
      tried.current = false
      return
    }
    if (tried.current) return
    tried.current = true
    void (async () => {
      if (reopen && (await reopen())) {
        const again = await refetch()
        if (!again.error) return
      }
      setGone(true)
    })()
  }, [lost, reopen, refetch])
  const rev = state.data && !isRedirect(state.data) ? state.data.rev : undefined
  useEffect(() => {
    if (rev !== undefined && data && rev !== data.rev) void refetch()
    // Only a new answer of the state says so: a page that is still the old one is not asked for again and again.
  }, [rev]) // eslint-disable-line react-hooks/exhaustive-deps

  const redirect =
    query.data && isRedirect(query.data) ? query.data : state.data && isRedirect(state.data) ? state.data : undefined
  if (redirect) return <Navigate to={inApp(redirect)} replace />
  const proof = proofOf(query.error) ?? proofOf(state.error)
  if (proof) return frame(null, <Proof tenant={proof} onVerified={() => void refetch()} />)
  if (gone) return frame(null, <ShareNotice icon={FileX} title={tps.reader.goneTitle} text={tps.reader.goneText} />)
  if (data)
    return frame(
      data.title || tps.reader.untitled,
      <>
        <SharedBody space={space} data={data} pageHref={pageHref} titleRef={titleRef} />
        {after?.(data)}
      </>,
    )
  if (notThere(query.error)) return missing
  if (query.isError)
    return frame(
      null,
      <ErrorState error={query.error} message={tps.reader.unreachable} onRetry={() => void query.refetch()} />,
    )
  return frame(
    null,
    <div className="mx-auto w-full max-w-[39rem] px-5 pt-8">
      <PanelSkeleton />
    </div>,
  )
}
