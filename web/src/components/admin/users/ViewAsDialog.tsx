import { useEffect, useRef, useState, type FormEvent } from 'react'
import { manageApi } from '@/api/manage'
import { ApiError } from '@/api/client'
import { approvalOf, safeguardsApi } from '@/api/safeguards'
import type { ViewAsStart } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { useTenant } from '@/components/layout/TenantProvider'
import { Spinner } from '@/components/common'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useInScope } from '@/lib/scopedClient'
import { browserAddress } from '@/lib/orgAddress'
import { dropKept, useKept } from '@/lib/kept'
import { viewAsEntry } from '@/lib/viewAs'
import { absoluteTime } from '@/lib/time'
import { tc } from '@/i18n/console'
import { tsg } from '@/i18n/safeguards'

// How often the dialog asks how a waiting request is going: often enough to feel alive, rarely enough to cost nothing.
const POLL_MS = 4_000

// Where the request stands (docs/api.md, "Administrators' views of people"): asking why; waiting for a second
// administrator (the approval is polled; once approved the same request is sent again); waiting for the person (the
// view's state is polled; it starts by itself after 24 hours); ready (the view is open for use); or ended.
type Phase =
  | { at: 'form' }
  | { at: 'approval'; approval: string }
  | { at: 'waiting'; startsAt: string }
  | { at: 'ready'; id: string }
  | { at: 'ended'; why: 'denied' | 'expired' | 'declined' }

// Asks why, then opens the app as the person sees it in a new tab (docs/api.md, "Viewing as a person"). The tab is
// opened at once, while the click still counts as the person's (a browser blocks a window opened after a wait), and is
// sent to the view when the server has opened it; a refusal, or a wait, closes it again. A view that had to wait, or
// that the browser did not let a tab open for, is opened from a link, which is a click again.
export function ViewAsDialog({
  user,
  name,
  onClose,
  pollMs = POLL_MS,
}: {
  user: string
  name: string
  onClose: () => void
  pollMs?: number
}) {
  const inScope = useInScope()
  const form = `view-as:${useTenant().current}:${user}:`
  const [reason, setReason] = useKept(`${form}reason`, '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [phase, setPhase] = useState<Phase>({ at: 'form' })
  const [canceling, setCanceling] = useState(false)
  const [checkFailed, setCheckFailed] = useState(false)
  const text = reason.trim()
  const ok = text.length >= 1 && text.length <= 500
  const sent = useRef(text)

  // What a started or waiting answer leads to. `tab` is the window made for the click that sent it, when there was one.
  const arrived = (view: ViewAsStart, tab: Window | null) => {
    dropKept(form)
    if ('state' in view) {
      tab?.close()
      setPhase({ at: 'waiting', startsAt: view.startsAt })
      return
    }
    // The tab comes back to this page (the person's, in the console's scope) when the view is left.
    const to = viewAsEntry(view.id, browserAddress())
    if (!tab) return setPhase({ at: 'ready', id: view.id })
    tab.opener = null
    tab.location.href = to
    onClose()
  }
  // Sends the request: from the form's button (with a tab made for it) or again after an approval (without one).
  const send = async (tab: Window | null) => {
    setError('')
    try {
      // The view keeps the console's scope: a tenant's, when the console is in one.
      arrived(await inScope(() => manageApi.startViewAs(user, sent.current)), tab)
    } catch (err) {
      tab?.close()
      const approval = approvalOf(err)
      if (approval) setPhase({ at: 'approval', approval })
      else {
        setPhase({ at: 'form' })
        setError(err instanceof ApiError ? err.message : tc.person.viewAsDialog.failed)
      }
    }
  }
  const start = async (e: FormEvent) => {
    e.preventDefault()
    if (!ok || busy) return
    setBusy(true)
    sent.current = text
    const tab = window.open('', '_blank')
    try {
      await send(tab)
    } finally {
      setBusy(false)
    }
  }

  // The polling: the approval while it waits, the view while the person has to answer. Each step ends the wait when its
  // answer says it is over.
  const at = phase.at
  const approval = phase.at === 'approval' ? phase.approval : ''
  useEffect(() => {
    if (at !== 'approval' && at !== 'waiting') return
    let live = true
    let timer: ReturnType<typeof setTimeout>
    const step = async () => {
      try {
        if (at === 'approval') {
          const a = await inScope(() => safeguardsApi.approval(approval))
          if (!live) return
          if (a.state === 'denied' || a.state === 'expired') return setPhase({ at: 'ended', why: a.state })
          // Approved (or used by this very request's earlier send): the same request goes again.
          if (a.state !== 'pending') return void send(null)
        } else {
          const v = await inScope(() => manageApi.viewAsStatus(user))
          if (!live) return
          if (v.state === 'started' && v.id) return setPhase({ at: 'ready', id: v.id })
          if (v.state === 'declined' || v.state === 'denied' || v.state === 'expired')
            return setPhase({ at: 'ended', why: v.state })
          if (v.state === 'none') return setPhase({ at: 'form' })
        }
        setCheckFailed(false)
      } catch {
        if (!live) return
        setCheckFailed(true)
      }
      timer = setTimeout(() => void step(), pollMs)
    }
    timer = setTimeout(() => void step(), pollMs)
    return () => {
      live = false
      clearTimeout(timer)
    }
    // `send` is made anew each render and reads only state through refs and the scope.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, approval, pollMs, user])

  // Withdraws a waiting request (the view that waits for the person) and leaves.
  const cancel = async () => {
    setCanceling(true)
    try {
      await inScope(() => manageApi.endViewAs(user))
    } catch {
      // It started, ended or was gone: either way nothing waits any more.
    }
    onClose()
  }

  const idle = phase.at === 'form'
  // Not while the reason is being sent: opened again it would offer it to be sent a second time.
  return (
    <Dialog open asks onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent sheet className="sm:max-w-md" data-slot="view-as-dialog">
        {idle ? (
          <form onSubmit={(e) => void start(e)} className="grid min-w-0 gap-4">
            <DialogHeader>
              <DialogTitle>{tc.person.viewAsDialog.title(name)}</DialogTitle>
              <DialogDescription>{tc.person.viewAsDialog.help}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-1.5">
              <Label htmlFor="view-as-reason">{tc.person.viewAsDialog.reason}</Label>
              <Textarea
                id="view-as-reason"
                rows={3}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">{tc.person.viewAsDialog.reasonHelp}</p>
            </div>
            <FormNotice>{error}</FormNotice>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  dropKept(form)
                  onClose()
                }}
              >
                {tc.person.viewAsDialog.cancel}
              </Button>
              <Button type="submit" disabled={!ok || busy}>
                {busy && <Spinner />}
                {busy ? tc.person.viewAsDialog.starting : tc.person.viewAsDialog.start}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="grid min-w-0 gap-4">
            <Waiting
              phase={phase}
              name={name}
              checkFailed={checkFailed}
              canceling={canceling}
              onCancel={() => void cancel()}
              onClose={onClose}
              onAgain={() => {
                setPhase({ at: 'form' })
                setError('')
              }}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

// The dialog after the request was sent: what it waits for, or how it ended.
function Waiting({
  phase,
  name,
  checkFailed,
  canceling,
  onCancel,
  onClose,
  onAgain,
}: {
  phase: Exclude<Phase, { at: 'form' }>
  name: string
  checkFailed: boolean
  canceling: boolean
  onCancel: () => void
  onClose: () => void
  onAgain: () => void
}) {
  const v = tsg.viewAs
  const head = (title: string, body: string) => (
    <DialogHeader>
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription>{body}</DialogDescription>
    </DialogHeader>
  )
  const note = checkFailed && (
    <p className="text-xs text-muted-foreground" role="status">
      {v.checkFailed}
    </p>
  )
  switch (phase.at) {
    case 'approval':
      return (
        <div className="grid gap-4" data-slot="view-as-approval">
          {head(v.approvalTitle, v.approvalBody)}
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Spinner />
            {v.approvalStatus}
          </p>
          {note}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {v.close}
            </Button>
          </DialogFooter>
        </div>
      )
    case 'waiting':
      return (
        <div className="grid gap-4" data-slot="view-as-waiting">
          {head(v.waitingTitle(name), v.waitingBody(name, absoluteTime(phase.startsAt)))}
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Spinner />
            {v.waitingStatus}
          </p>
          {note}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={canceling} onClick={onCancel}>
              {canceling && <Spinner />}
              {canceling ? v.canceling : v.cancelRequest}
            </Button>
          </DialogFooter>
        </div>
      )
    case 'ready':
      return (
        <div className="grid gap-4" data-slot="view-as-ready">
          {head(v.readyTitle, v.readyBody(name))}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {v.close}
            </Button>
            <Button
              render={
                <a href={viewAsEntry(phase.id, browserAddress())} target="_blank" rel="noopener" onClick={onClose} />
              }
            >
              {tc.person.viewAsDialog.openLink}
            </Button>
          </DialogFooter>
        </div>
      )
    case 'ended': {
      const text =
        phase.why === 'denied'
          ? [v.deniedTitle, v.deniedBody]
          : phase.why === 'expired'
            ? [v.expiredTitle, v.expiredBody]
            : [v.declinedTitle, v.declinedBody(name)]
      return (
        <div className="grid gap-4" data-slot="view-as-ended" data-why={phase.why}>
          {head(text[0], text[1])}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {v.close}
            </Button>
            <Button type="button" onClick={onAgain}>
              {v.again}
            </Button>
          </DialogFooter>
        </div>
      )
    }
  }
}
