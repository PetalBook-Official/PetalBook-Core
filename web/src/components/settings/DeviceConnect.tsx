import { useCallback, useEffect, useRef, useState } from 'react'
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
import { tg } from '@/i18n/github'

type Phase =
  | { at: 'starting' }
  | { at: 'waiting'; start: DeviceStart }
  | { at: 'ended'; why: 'expired' | 'denied' | 'off' | 'other'; message: string }

// "Connect with a code": for where GitHub cannot send the browser back to the server (the local engine, a terminal).
// It shows the code to enter on GitHub, with a button to copy it and one to open GitHub's page, and polls the server
// at the pace the server says until the person has approved.
export function DeviceConnectButton({ provider, disabled }: { provider: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => setOpen(true)}>
        <KeyRound aria-hidden="true" />
        {tg.device.open}
      </Button>
      {open && <DeviceConnectDialog provider={provider} onClose={() => setOpen(false)} />}
    </>
  )
}

export function DeviceConnectDialog({ provider, onClose }: { provider: string; onClose: () => void }) {
  const d = tg.device
  const qc = useQueryClient()
  const [phase, setPhase] = useState<Phase>({ at: 'starting' })
  const [copied, setCopied] = useState(false)
  // The run that is current: a closed or restarted dialog ends the older one, whatever it still has in flight.
  const run = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const poll = useCallback(
    async (mine: number) => {
      try {
        const r = await deviceApi.poll(provider)
        if (run.current !== mine) return
        if ('connected' in r) {
          await Promise.all([
            qc.invalidateQueries({ queryKey: keys.connections }),
            qc.invalidateQueries({ queryKey: keys.spaces }),
          ])
          toast.success(d.done)
          onClose()
          return
        }
        timer.current = setTimeout(() => void poll(mine), Math.max(1, r.interval) * 1000)
      } catch (e) {
        if (run.current !== mine) return
        if (e instanceof ApiError && e.status === 410) setPhase({ at: 'ended', why: 'expired', message: d.expired })
        else if (e instanceof ApiError && e.code === 'provider_refused')
          setPhase({ at: 'ended', why: 'denied', message: e.message || d.denied })
        else if (e instanceof ApiError && e.code === 'account_in_use')
          setPhase({ at: 'ended', why: 'other', message: d.accountInUse })
        else if (e instanceof ApiError && e.code === 'different_account')
          setPhase({ at: 'ended', why: 'other', message: d.differentAccount })
        else setPhase({ at: 'ended', why: 'other', message: e instanceof ApiError ? e.message : d.failed })
      }
    },
    [provider, qc, onClose, d],
  )

  const begin = useCallback(async () => {
    const mine = ++run.current
    clearTimeout(timer.current)
    setPhase({ at: 'starting' })
    setCopied(false)
    try {
      const start = await deviceApi.start(provider)
      if (run.current !== mine) return
      setPhase({ at: 'waiting', start })
      // GitHub asks to be left alone for the interval before the first poll.
      timer.current = setTimeout(() => void poll(mine), Math.max(1, start.interval) * 1000)
    } catch (e) {
      if (run.current !== mine) return
      if (e instanceof ApiError && e.code === 'provider_refused')
        setPhase({ at: 'ended', why: 'off', message: e.message || d.off })
      else setPhase({ at: 'ended', why: 'other', message: e instanceof ApiError ? e.message : d.failed })
    }
  }, [provider, poll, d])

  useEffect(() => {
    void begin()
    return () => {
      run.current++
      clearTimeout(timer.current)
    }
    // Once, when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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
      <DialogContent className="w-[calc(100vw-1rem)] max-w-md gap-4 sm:max-w-md" data-testid="device-connect">
        <DialogHeader>
          <DialogTitle>{d.title}</DialogTitle>
          <DialogDescription>{d.help}</DialogDescription>
        </DialogHeader>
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
                  className="pointer-coarse:min-h-11"
                  onClick={() => void copy(phase.start.userCode)}
                >
                  {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                  {copied ? d.copied : d.copy}
                </Button>
              </div>
            </div>
            <div>
              <Button
                variant="default"
                className="pointer-coarse:min-h-11"
                render={<a href={phase.start.verificationUri} target="_blank" rel="noreferrer noopener" />}
              >
                {d.openGitHub}
                <ExternalLink aria-hidden="true" />
              </Button>
            </div>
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
                <Button type="button" variant="outline" onClick={() => void begin()}>
                  {d.again}
                </Button>
              </div>
            )}
          </div>
        )}
        <div className="flex justify-end">
          <Button type="button" variant="outline" className="pointer-coarse:min-h-11" onClick={onClose}>
            {phase.at === 'waiting' ? d.cancel : d.close}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
