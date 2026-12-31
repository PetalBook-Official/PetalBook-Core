import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, Copy, ExternalLink, KeyRound } from 'lucide-react'
import { toast } from 'sonner'
import { deviceApi } from '@/api/device'
import { ApiError } from '@/api/client'
import { keys } from '@/api/hooks'
import type { DeviceStart } from '@/api/types'
import { Spinner } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { keepMadeFor } from '@/lib/currentTenant'
import { usePrivate } from '@/lib/privateEntry'
import { tg } from '@/i18n/github'
import { Swap } from '@/components/ui/motion'

// The address comes from the provider's answer: only an absolute https address is made a link.
function isHttps(v: string): boolean {
  try {
    const u = new URL(v)
    return u.protocol === 'https:' && u.hostname !== '' && u.username === ''
  } catch {
    return false
  }
}

type Phase =
  | { at: 'starting' }
  | { at: 'waiting'; start: DeviceStart }
  | { at: 'ended'; why: 'expired' | 'denied' | 'off' | 'other'; message: string }

// "Connect with a code": for where GitHub cannot send the browser back to the server (the local engine, a terminal).
// It shows the code to enter on GitHub, with a button to copy it and one to open GitHub's page, and polls the server
// at the pace the server says until the person has approved.
export function DeviceConnectButton({ provider, disabled }: { provider: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const qc = useQueryClient()
  const [phase, setPhase] = useState<Phase>({ at: 'starting' })
  // The run that is current and its timer: a closed or restarted dialog ends the older run, whatever it still has in flight.
  const flow = useRef<{ run: number; timer?: ReturnType<typeof setTimeout> }>({ run: 0 })
  const d = tg.device

  useEffect(() => {
    const f = flow.current
    return () => {
      f.run++
      clearTimeout(f.timer)
    }
  }, [])

  const stop = () => {
    flow.current.run++
    clearTimeout(flow.current.timer)
    setOpen(false)
  }

  const begin = async () => {
    const f = flow.current
    const mine = ++f.run
    // The account that is connected is this person's: the polls go on from a timer.
    const madeFor = keepMadeFor()
    clearTimeout(f.timer)
    setOpen(true)
    setPhase({ at: 'starting' })
    const ended = (why: 'expired' | 'denied' | 'off' | 'other', message: string) =>
      setPhase({ at: 'ended', why, message })
    async function poll() {
      try {
        const r = await madeFor(() => deviceApi.poll(provider))
        if (f.run !== mine) return
        if ('connected' in r) {
          await Promise.all([
            qc.invalidateQueries({ queryKey: keys.connections }),
            qc.invalidateQueries({ queryKey: keys.spaces }),
          ])
          toast.success(d.done)
          setOpen(false)
          return
        }
        f.timer = setTimeout(() => void poll(), Math.max(1, r.interval) * 1000)
      } catch (e) {
        if (f.run !== mine) return
        if (e instanceof ApiError && e.status === 410) ended('expired', d.expired)
        else if (e instanceof ApiError && e.code === 'provider_refused') ended('denied', e.message || d.denied)
        else if (e instanceof ApiError && e.code === 'account_in_use') ended('other', d.accountInUse)
        else if (e instanceof ApiError && e.code === 'different_account') ended('other', d.differentAccount)
        else ended('other', e instanceof ApiError ? e.message : d.failed)
      }
    }
    try {
      const start = await deviceApi.start(provider)
      if (f.run !== mine) return
      setPhase({ at: 'waiting', start })
      // GitHub asks to be left alone for the interval before the first poll.
      f.timer = setTimeout(() => void poll(), Math.max(1, start.interval) * 1000)
    } catch (e) {
      if (f.run !== mine) return
      if (e instanceof ApiError && e.code === 'provider_refused') ended('off', e.message || d.off)
      else ended('other', e instanceof ApiError ? e.message : d.failed)
    }
  }

  return (
    <>
      <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => void begin()}>
        <KeyRound aria-hidden="true" />
        {d.open}
      </Button>
      {open && <DeviceDialog phase={phase} onAgain={() => void begin()} onClose={stop} />}
    </>
  )
}

function DeviceDialog({ phase, onAgain, onClose }: { phase: Phase; onAgain: () => void; onClose: () => void }) {
  const d = tg.device
  const [copied, setCopied] = useState(false)
  usePrivate(phase.at === 'waiting')
  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
    } catch {
      toast.error(d.copyFailed)
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md gap-4 sm:max-w-md" data-testid="device-connect">
        <DialogHeader>
          <DialogTitle>{d.title}</DialogTitle>
          <DialogDescription>{d.help}</DialogDescription>
        </DialogHeader>
        <Swap on={phase.at}>
          {phase.at === 'starting' && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
              <Spinner />
              {d.starting}
            </p>
          )}
          {phase.at === 'waiting' && (
            <div className="grid gap-3">
              <div className="grid gap-1">
                <span className="text-xs text-muted-foreground">{d.code}</span>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <code
                    className="min-w-0 rounded-md border bg-muted px-3 py-2 font-mono text-xl tracking-widest break-all select-all"
                    data-testid="device-code"
                  >
                    {phase.start.userCode}
                  </code>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"

                    onClick={() => void copy(phase.start.userCode)}
                  >
                    {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                    {copied ? d.copied : d.copy}
                  </Button>
                </div>
              </div>
              {isHttps(phase.start.verificationUri) && (
                <div>
                  <Button
                    variant="default"

                    render={<a href={phase.start.verificationUri} target="_blank" rel="noreferrer noopener" />}
                  >
                    {d.openGitHub}
                    <ExternalLink aria-hidden="true" />
                  </Button>
                </div>
              )}
              <p
                className="flex items-center gap-2 text-sm text-muted-foreground"
                role="status"
                data-testid="device-waiting"
              >
                <Spinner />
                {d.waiting}
              </p>
            </div>
          )}
          {phase.at === 'ended' && (
            <div className="grid gap-3">
              <p role="alert" className="text-sm text-destructive">
                {phase.message}
              </p>
              {phase.why !== 'off' && (
                <div>
                  <Button type="button" variant="outline" onClick={onAgain}>
                    {d.again}
                  </Button>
                </div>
              )}
            </div>
          )}
        </Swap>
        <div className="flex justify-end">
          <Button type="button" variant="outline" onClick={onClose}>
            {phase.at === 'waiting' ? d.cancel : d.close}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
