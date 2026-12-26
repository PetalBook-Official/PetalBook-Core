import { useEffect, useState } from 'react'
import { api, ApiError } from '@/api/client'
import type { InviteCodeAnswer } from '@/api/types'
import { useNotice } from '@/lib/useNotice'
import { lang, t } from '@/i18n'
import { ts } from '@/i18n/signin'

// The code that proves the address of an invitation (docs/api.md, "An invitation that names an address"): asked for by
// a button, entered, and answered with a token of the page's own. `onProved` takes that answer; `onStale` is called when
// the invitation is no longer as the page read it (gone, or nothing to prove any more), and the page reads it again.
export function useInviteCode({
  token,
  onProved,
  onStale,
}: {
  token: string
  onProved: (answer: InviteCodeAnswer) => void
  onStale: () => void
}) {
  // A code was sent: the step that takes it.
  const [sent, setSent] = useState(false)
  const [sending, setSending] = useState(false)
  const [checking, setChecking] = useState(false)
  const notice = useNotice()
  const { say, hold, settle } = notice
  const [info, setInfo] = useState('')
  const [until, setUntil] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (until <= now) return
    const id = setTimeout(() => setNow(Date.now()), 1000)
    return () => clearTimeout(id)
  }, [until, now])

  const reset = () => {
    setSent(false)
    setSending(false)
    setChecking(false)
    setInfo('')
    setUntil(0)
    say('')
  }
  // What both calls may be refused with: the invitation changed, or a limit (which says nothing of how long).
  const refused = (err: unknown) => {
    if (err instanceof ApiError && ['not_found', 'mail_not_configured', 'invalid'].includes(err.code)) {
      reset()
      return onStale()
    }
    if (err instanceof ApiError && err.code === 'rate_limited') say(ts.login.rateLimited)
    else say(err instanceof ApiError ? err.message : t.auth.failed)
  }

  const send = async () => {
    if (sending) return
    setSending(true)
    hold()
    setInfo('')
    try {
      const r = await api.beginInviteCode(token, lang)
      const at = Date.now()
      setNow(at)
      setUntil(at + r.resendAfter * 1000)
      say('')
      if (sent) setInfo(ts.emailCode.resent)
      setSent(true)
    } catch (err) {
      refused(err)
    }
    settle()
    setSending(false)
  }

  const finish = async (code: string) => {
    if (checking) return
    setChecking(true)
    hold()
    setInfo('')
    try {
      const answer = await api.finishInviteCode(token, code)
      reset()
      return onProved(answer)
    } catch (err) {
      refused(err)
    }
    settle()
    setChecking(false)
  }

  return {
    sent,
    sending,
    checking,
    send,
    finish,
    reset,
    info,
    notice,
    resendIn: Math.max(0, Math.ceil((until - now) / 1000)),
  }
}
