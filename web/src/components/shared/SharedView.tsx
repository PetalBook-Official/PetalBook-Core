// A shared page, read and kept up to date (docs/api.md, "Sharing one page, and links"): it asks every `pollAfter` seconds
// whether the page changed. Who can read the space is taken to the page there. A page that can no longer be read is
// taken off the screen; what was typed on it and not saved can still be copied. Who may edit it gets the editor (a chunk
// of its own), and somebody whose address was invited is asked first. Without an account the page is read until they ask
// to edit it, for only so many such people edit at a time.

import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { Navigate } from 'react-router'
import { FileX } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { api, ApiError } from '@/api/client'
import { useSession } from '@/api/hooks'
import type { SharedGoneDraft, SharedInvited, SharedPage, SharedRedirect } from '@/api/types'
import { ErrorState } from '@/components/common'
import { NoCopies } from '@/components/layout/NoCopies'
import { topBarTextButton } from '@/components/layout/topBarStyles'
import { CopyText, LostBar } from '@/components/sharing/LostBar'
import { PanelSkeleton } from '@/components/skeletons'
import { chunk } from '@/lib/chunk'
import { useNewerPage } from '@/lib/newerPage'
import { noCopies } from '@/lib/sendOut'
import { tgu } from '@/i18n/guests'
import { tps } from '@/i18n/pageSharing'
import { GUEST, guestUnsent, useGuestPlace } from './guestPlace'
import { Invited } from './Invited'
import { ShareNotice } from './Notice'
import { Proof } from './Proof'
import { SharedBody } from './SharedBody'
import type { SharedAt } from './sharedDoc'
import { StatusSlot } from './statusSlot'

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
  const { refetch } = query
  const data = query.data && !isRedirect(query.data) && !isInvited(query.data) ? query.data : undefined
  const session = useSession().data
  const user = session?.user?.id
  const guest = session?.mode === 'accounts' && !user
  const editor = user ?? (guest ? GUEST : undefined)
  // The page as it was when it could first be edited: from then on the editor stays, whatever else changes, for as long
  // as it is the same person's.
  const [begunBy, setBegunBy] = useState<{ who: string; page: SharedPage; pressed: boolean } | null>(null)
  const editing = begunBy && begunBy.who === editor ? begunBy : null
  if (!editing && user && data?.access === 'edit') setBegunBy({ who: user, page: data, pressed: false })
  const guestMay = guest && data?.access === 'edit'
  const pressed = useRef(false)
  const place = useGuestPlace(space, page, async () => {
    const now = (await refetch()).data
    if (now && 'access' in now && now.access === 'edit') setBegunBy({ who: GUEST, page: now, pressed: pressed.current })
  })
  // Who was at it goes on where they were, if there is room.
  const resumed = useRef(false)
  const [noRoom, setNoRoom] = useState(false)
  const { enter } = place
  const begun = guestMay && !editing && !!data.draft
  useEffect(() => {
    if (!guestMay || resumed.current) return
    resumed.current = true
    if (begun || guestUnsent(space, page)) void enter(true).then((ok) => setNoRoom(!ok))
  }, [guestMay, begun, space, page]) // eslint-disable-line react-hooks/exhaustive-deps
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const unsaved = useRef<(() => string | null) | null>(null)
  // What was typed is told to nobody else.
  useEffect(
    () => () => {
      unsaved.current = null
    },
    [editor],
  )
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
  if (data && editing && editor)
    return (
      <>
        {paper}
        <SharedEditor
          key={editor}
          waiting={frame(data.title || tps.reader.untitled, WAITING)}
          space={space}
          userId={editor}
          guest={guest}
          takesFocus={editing.pressed}
          initial={editing.page}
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
  if (data) {
    const reading = frame(
      data.title || tps.reader.untitled,
      <>
        {paper}
        {guest && (!guestMay || noRoom) && <GuestLeft space={space} data={data} />}
        <SharedBody space={space} data={data} pageHref={pageHref} titleRef={titleRef} />
        {after?.(data)}
      </>,
    )
    if (!guest) return reading
    return (
      <StatusSlot value={setSlot}>
        {reading}
        {guestMay &&
          slot &&
          createPortal(
            // (What stands there on a touch screen is as wide as an icon: this has words.)
            <span className="contents">
              <button
                type="button"
                className={topBarTextButton}
                disabled={place.busy}
                onClick={() => {
                  pressed.current = true
                  void enter()
                }}
              >
                {tgu.page.edit}
              </button>
            </span>,
            slot,
          )}
        {place.dialog}
      </StatusSlot>
    )
  }
  if (notThere(query.error)) {
    // Somebody who was editing a page that is gone is given their own text with the refusal; without an account it is
    // what this browser still has.
    const left = (query.error as ApiError).draft as unknown as SharedGoneDraft | undefined
    if (left && user) return frame(null, <GoneDraft space={space} page={page} userId={user} server={left} />)
    if (left && !session) return frame(null, WAITING)
    const unsent = guest ? guestUnsent(space, page) : null
    return unsent ? frame(null, <GuestGone text={unsent} />) : missing
  }
  if (query.isError)
    return frame(
      null,
      <ErrorState error={query.error} message={tps.reader.unreachable} onRetry={() => void query.refetch()} />,
    )
  return frame(null, WAITING)
}

// What somebody without an account typed into a page that they can only read by now.
function GuestLeft({ space, data }: { space: string; data: SharedPage }) {
  const [unsent] = useState(() => guestUnsent(space, data.id))
  // (Of one that is paused, what the server has is written later.)
  const text = unsent ?? (data.access === 'edit' || data.guestEdit === 'full' ? undefined : data.draft?.body)
  return <LostBar open={!!text} says={tgu.page.held} text={text ? () => text : null} />
}

// The same, of a page that is gone.
export function GuestGone({ text }: { text: string }) {
  return (
    <ShareNotice icon={FileX} title={tps.reader.goneTitle} text={tps.editing.lostText}>
      <CopyText text={() => text} />
    </ShareNotice>
  )
}

const WAITING = (
  <div className="mx-auto w-full max-w-[39rem] px-5 pt-8">
    <PanelSkeleton />
  </div>
)
