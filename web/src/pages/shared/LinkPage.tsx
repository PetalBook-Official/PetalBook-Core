// `/l/{link}#{key}`: a page opened by its link (docs/api.md, "Sharing one page, and links"). The key is taken from after
// the `#` and sent once, in the body of the request that opens the link (lib/linkKey). The page then stands alone; a
// link to a whole space leads to the space itself.

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Clock, FileX, KeyRound, Link2Off, LogIn } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '@/api/client'
import { keys, useSession } from '@/api/hooks'
import { sharedListKey } from '@/api/pageSharing'
import { ErrorState, Spinner } from '@/components/common'
import { ShareNotice } from '@/components/shared/Notice'
import { Proof } from '@/components/shared/Proof'
import { ReaderFrame } from '@/components/shared/ReaderFrame'
import { guestUnsent } from '@/components/shared/guestPlace'
import { GuestGone, SharedView } from '@/components/shared/SharedView'
import { Button } from '@/components/ui/button'
import { Arrive } from '@/components/ui/motion'
import { loginUrl } from '@/lib/auth'
import { dropLinkKey, keepLinkKey, keepLinkTarget, linkKey, linkTarget } from '@/lib/linkKey'
import { spaceUrls } from '@/lib/urls'
import { tps } from '@/i18n/pageSharing'

const sharedHref = (space: string, page: string) => `/shared/${encodeURIComponent(space)}/${encodeURIComponent(page)}`
// The refusals of a session that has a step left (held, or the terms).
const UNFINISHED = ['passkey_required', 'password_change_required', 'terms_required']

export default function LinkPage() {
  const { link = '' } = useParams()
  // Another link is another page: nothing of this one stays.
  return <Opening key={link} link={link} />
}

function Opening({ link }: { link: string }) {
  const session = useSession()
  // `n` counts the keys: the key itself is in no query's name.
  const [{ key, n }, setKey] = useState(() => ({ key: linkKey(link), n: 0 }))
  useEffect(() => {
    const read = () => setKey((v) => ({ key: linkKey(link), n: v.n + 1 }))
    window.addEventListener('hashchange', read)
    return () => window.removeEventListener('hashchange', read)
  }, [link])
  const open = useQuery({
    queryKey: ['shared', 'open', link, n],
    queryFn: async () => {
      const v = await api.openLink(link, key)
      dropLinkKey()
      keepLinkTarget(link, v.space, v.page)
      return v
    },
    enabled: !!key && !!session.data,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  })
  // Opened before on this device, and the address has lost its key since (a sign-in).
  const [before] = useState(() => (key ? null : linkTarget(link)))
  const target = open.data ?? (key ? null : before)

  // A link to a whole space leads into the app: its pages are read where a member reads them.
  const wholeSpace = target && !target.page ? target.space : ''
  const noted = !!open.data && !open.data.guest
  const navigate = useNavigate()
  const qc = useQueryClient()
  useEffect(() => {
    if (!wholeSpace) return
    // What the lists said before it was opened does not count.
    for (const queryKey of [keys.spaces, keys.openedSpace(wholeSpace), sharedListKey])
      void qc.invalidateQueries({ queryKey })
    void navigate(spaceUrls(wholeSpace).home(), { replace: true, state: { noted } })
  }, [wholeSpace, noted, navigate, qc])

  const keep = useCallback(() => keepLinkKey(link, key), [link, key])
  const reopen = useCallback(async () => {
    if (!key) return false
    try {
      await api.openLink(link, key)
      return true
    } catch {
      return false
    }
  }, [link, key])

  const frame = (title: string | null, body: ReactNode) => (
    <ReaderFrame title={title} back={`/l/${encodeURIComponent(link)}`} onSignIn={keep}>
      {body}
    </ReaderFrame>
  )
  const again = <ShareNotice icon={KeyRound} title={tps.reader.againTitle} text={tps.reader.againText} />
  const waiting = frame(
    null,
    <Arrive
      waiting={
        <p role="status" className="pb-late flex items-center justify-center gap-2 py-20 text-sm text-muted-foreground">
          <Spinner />
          {tps.reader.opening}
        </p>
      }
    >
      {null}
    </Arrive>,
  )
  if (session.isError && !session.data)
    return frame(
      null,
      <ErrorState error={session.error} message={tps.reader.unreachable} onRetry={() => void session.refetch()} />,
    )
  if (!session.data) return waiting
  if (target && !wholeSpace)
    return (
      <SharedView
        space={target.space}
        page={target.page}
        pageHref={sharedHref}
        reopen={reopen}
        missing={frame(null, again)}
        frame={frame}
        after={(page) =>
          // Those who stand in the space's organization are not noted.
          open.data && !open.data.guest && page.space === null ? (
            <p className="mx-auto w-full max-w-[39rem] px-5 pb-8 text-xs text-muted-foreground">{tps.reader.noted}</p>
          ) : null
        }
      />
    )
  if (!key && !wholeSpace) return frame(null, again)
  if (open.isError)
    return frame(null, <Refused link={link} error={open.error} keep={keep} retry={() => void open.refetch()} />)
  return waiting
}

function Refused({ link, error, keep, retry }: { link: string; error: Error; keep: () => void; retry: () => void }) {
  const navigate = useNavigate()
  const code = error instanceof ApiError ? error.code : ''
  const status = error instanceof ApiError ? error.status : 0
  const tenant = error instanceof ApiError ? (error.body as { tenant?: string } | undefined)?.tenant : undefined
  const signIn = code === 'sign_in_required' || status === 401
  const unfinished = UNFINISHED.includes(code)
  const dead = status === 404 || status === 400
  // What was typed here without an account and never sent, on a page this link led to before.
  const guest = !useSession().data?.user
  const [kept] = useState(() => {
    const at = guest ? linkTarget(link) : null
    return at?.page ? guestUnsent(at.space, at.page) : null
  })
  // Where the way on leads elsewhere and back, the key waits.
  useEffect(() => {
    if (signIn || unfinished || tenant) keep()
    if (dead) dropLinkKey()
  }, [signIn, unfinished, tenant, dead, keep])
  if (signIn)
    return (
      <ShareNotice icon={LogIn} title={tps.reader.signInTitle} text={tps.reader.signInText}>
        <Button type="button" onClick={() => void navigate(loginUrl(`/l/${encodeURIComponent(link)}`))}>
          {tps.reader.signIn}
        </Button>
      </ShareNotice>
    )
  if (unfinished)
    return (
      <ShareNotice icon={LogIn} title={tps.reader.finishTitle} text={tps.reader.finishText}>
        <Button type="button" onClick={() => void navigate('/')}>
          {tps.reader.finish}
        </Button>
      </ShareNotice>
    )
  if (tenant) return <Proof tenant={tenant} onVerified={retry} />
  if (dead && kept) return <GuestGone text={kept} />
  if (dead) return <ShareNotice icon={Link2Off} title={tps.reader.deadTitle} text={tps.reader.deadText} />
  if (status === 429) return <Busy error={error as ApiError} retry={retry} />
  if (code === 'view_as_read_only') return <ShareNotice icon={FileX} title={tps.reader.noTitle} text={error.message} />
  return <ErrorState error={error} message={tps.reader.unreachable} onRetry={retry} />
}

// Too many tries from this address: the wait is counted down, and the button comes back with its end.
function Busy({ error, retry }: { error: ApiError; retry: () => void }) {
  const [until] = useState(() => (error.at ?? Date.now()) + (error.retryAfter ?? 0) * 1000)
  const left = useCallback(() => Math.max(0, Math.ceil((until - Date.now()) / 1000)), [until])
  const [seconds, setSeconds] = useState(left)
  useEffect(() => {
    if (seconds <= 0) return
    const later = setTimeout(() => setSeconds(left()), 1000)
    return () => clearTimeout(later)
  }, [seconds, left])
  return (
    <ShareNotice icon={Clock} title={tps.reader.busyTitle} text={tps.reader.busyText(seconds)}>
      <Button type="button" variant="outline" disabled={seconds > 0} onClick={retry}>
        {tps.reader.retry}
      </Button>
    </ShareNotice>
  )
}
