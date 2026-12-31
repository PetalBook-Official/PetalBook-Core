// A shared page, read and kept up to date (docs/api.md, "Sharing one page, and links"): it asks every `pollAfter` seconds
// whether the page changed. Who can read the space is taken to the page there. A page that can no longer be read is
// taken off the screen; what was typed on it and not saved can still be copied. Who may edit it gets the editor (a chunk
// of its own), and somebody whose address was invited is asked first.

import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { Navigate } from 'react-router'
import { FileX } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { api, ApiError } from '@/api/client'
import { useSession } from '@/api/hooks'
import type { SharedGoneDraft, SharedInvited, SharedPage, SharedRedirect } from '@/api/types'
import { ErrorState } from '@/components/common'
import { NoCopies } from '@/components/layout/NoCopies'
import { CopyText } from '@/components/sharing/LostBar'
import { PanelSkeleton } from '@/components/skeletons'
import { chunk } from '@/lib/chunk'
import { useNewerPage } from '@/lib/newerPage'
import { noCopies } from '@/lib/sendOut'
import { tps } from '@/i18n/pageSharing'
import { Invited } from './Invited'
import { ShareNotice } from './Notice'
import { Proof } from './Proof'
import { SharedBody } from './SharedBody'
import type { SharedAt } from './sharedDoc'

const SharedEditor = chunk(() => import('./SharedEditor'))
const GoneDraft = chunk(() => import('./GoneDraft'))

// The page in the app, and nothing else the answer could name.
const inApp = (r: SharedRedirect) => (/^\/s\/[^/\\]+\/p\/[^/\\]+$/.test(r.redirect) ? r.redirect : '/')
const isRedirect = (v: object): v is SharedRedirect => 'redirect' in v
const isInvited = (v: object): v is SharedInvited => 'invited' in v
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
  const data = query.data && !isRedirect(query.data) && !isInvited(query.data) ? query.data : undefined
  const user = useSession().data?.user?.id
  // The page as it was when it could first be edited: from then on the editor stays, whatever else changes.
  const [editing, setEditing] = useState<SharedPage | null>(null)
  if (!editing && user && data?.access === 'edit') setEditing(data)
  const unsaved = useRef<(() => string | null) | null>(null)
  const [left, setLeft] = useState<string | null>(null)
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
      setLeft(unsaved.current?.() ?? null)
      setGone(true)
    })()
  }, [lost, reopen, refetch])
  const known = state.data && !isRedirect(state.data) ? state.data : undefined
  const rev = known?.rev
  const access = known?.access
  useEffect(() => {
    if (data && ((rev !== undefined && rev !== data.rev) || (access !== undefined && access !== data.access)))
      void refetch()
    // Only a new answer of the state says so: a page that is still the old one is not asked for again and again.
  }, [rev, access]) // eslint-disable-line react-hooks/exhaustive-deps

  // Whether copies may be made, as the newest of the two answers says it; one that does not say allows none.
  const newest = known && state.dataUpdatedAt >= query.dataUpdatedAt ? known : data
  const paper = noCopies({ canExport: newest?.canExport === true }) && <NoCopies words={tps.reader.noCopies} />

  const redirect =
    query.data && isRedirect(query.data) ? query.data : state.data && isRedirect(state.data) ? state.data : undefined
  const proof = proofOf(query.error) ?? proofOf(state.error)
  useNewerPage(
    `${space}/${page}`,
    data && !redirect && !proof && !gone ? data.newerFormat === true : query.isPending ? undefined : false,
  )
  if (redirect) return <Navigate to={inApp(redirect)} replace />
  if (proof) return frame(null, <Proof tenant={proof} onVerified={() => void refetch()} />)
  if (gone)
    return frame(
      null,
      <ShareNotice icon={FileX} title={tps.reader.goneTitle} text={left ? tps.editing.lostText : tps.reader.goneText}>
        {left && <CopyText text={() => left} />}
      </ShareNotice>,
    )
  if (query.data && isInvited(query.data))
    return frame(
      null,
      <Invited space={space} page={page} invitation={query.data.invited} onAccepted={() => void refetch()} />,
    )
  if (data && editing && user)
    return (
      <>
        {paper}
        <SharedEditor
          waiting={frame(data.title || tps.reader.untitled, WAITING)}
          space={space}
          userId={user}
          initial={editing}
          data={data}
          rev={rev}
          pageHref={pageHref}
          titleRef={titleRef}
          frame={frame}
          after={after?.(data)}
          onRefused={() => {
            void state.refetch()
            void refetch()
          }}
          unsavedRef={unsaved}
        />
      </>
    )
  if (data)
    return frame(
      data.title || tps.reader.untitled,
      <>
        {paper}
        <SharedBody space={space} data={data} pageHref={pageHref} titleRef={titleRef} />
        {after?.(data)}
      </>,
    )
  if (notThere(query.error)) {
    // Somebody who was editing a page that is gone is given their own text with the refusal.
    const left = (query.error as ApiError).draft as unknown as SharedGoneDraft | undefined
    if (!left) return missing
    return frame(null, user ? <GoneDraft space={space} page={page} userId={user} server={left} /> : WAITING)
  }
  if (query.isError)
    return frame(
      null,
      <ErrorState error={query.error} message={tps.reader.unreachable} onRetry={() => void query.refetch()} />,
    )
  return frame(null, WAITING)
}

const WAITING = (
  <div className="mx-auto w-full max-w-[39rem] px-5 pt-8">
    <PanelSkeleton />
  </div>
)
