// The way into a phone's app without an account (docs/design/apps.md §6.8): the small link under the first step, the page
// after it, and what stands there while the server cannot be reached.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { connection } from '@/api/exchange'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { FormMessage } from '@/components/auth/Field'
import { QUIET } from '@/components/auth/ProviderButtons'
import { openDevicePages } from '@/components/auth/useDevicePlace'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { useSystemOffline } from '@/hooks/use-system-offline'
import { awayNotice } from '@/lib/awayNotice'
import type { Place } from '@/lib/shell'
import { tryAgain } from '@/lib/tryAgain'
import { t } from '@/i18n'
import { te } from '@/i18n/entry'
import { ts } from '@/i18n/signin'

// The page after the link is one step deeper than the first: in the address (`device=1`), so that back leads out of it.
export function useDeviceStep(local: Place | undefined) {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const pushed = !!(useLocation().state as { device?: boolean } | null)?.device
  const change = (open: boolean) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p)
        if (open) next.set('device', '1')
        else next.delete('device')
        return next
      },
      open ? { state: { device: true } } : { replace: true },
    )
  return {
    open: !!local && params.get('device') === '1',
    show: () => change(true),
    back: () => (pushed ? void navigate(-1) : change(false)),
  }
}

// Under everything else of the first step. Used before, it opens at once; never used, it leads to the page after it.
export function DeviceLink({ local, onShow }: { local: Place | undefined; onShow: () => void }) {
  return (
    <Reveal open={!!local}>
      {local && (
        <button
          type="button"
          className={`${QUIET} w-full`}
          data-slot="device-link"
          onClick={() => (local.used ? void openDevicePages(local) : onShow())}
        >
          {local.used ? te.open : te.link}
        </button>
      )}
    </Reveal>
  )
}

export function DeviceStep({ local, onBack }: { local: Place; onBack: () => void }) {
  const [busy, setBusy] = useState(false)
  const step = useRef<HTMLDivElement>(null)
  // Nothing here needs the server: the label at the bottom of the window does not say that there is none.
  useLayoutEffect(() => (step.current ? awayNotice.watch(step.current) : undefined), [])
  const go = async () => {
    setBusy(true)
    await openDevicePages(local)
    setBusy(false)
  }
  return (
    <div ref={step} className="flex flex-col gap-3" data-slot="device-step">
      <Button type="button" size="lg" busy={busy} onClick={() => void go()}>
        {te.continue}
      </Button>
      <Button type="button" variant="ghost" size="lg" onClick={onBack}>
        {te.back}
      </Button>
    </div>
  )
}

// The frame of the sign-in page without its form: without the server it is not known which ways to sign in there are. It
// asks again by itself when the network returns (and as every failed read does, lib/connectionWatch).
export function EntryAway({ local, onRetry }: { local: Place; onRetry: () => unknown }) {
  const offline = useSystemOffline()
  const step = useDeviceStep(local)
  const [busy, setBusy] = useState(false)
  const line = useRef<HTMLDivElement>(null)
  // The label at the bottom of the window does not say it a second time.
  useLayoutEffect(() => {
    if (!step.open && line.current) return awayNotice.watch(line.current)
  }, [step.open])
  const again = useRef(onRetry)
  useEffect(() => void (again.current = onRetry))
  useEffect(() => {
    const back = () => void again.current()
    window.addEventListener('online', back)
    return () => window.removeEventListener('online', back)
  }, [])
  const retry = async () => {
    setBusy(true)
    // What is asked while nothing answers only fails again.
    if (connection.state() !== 'away' || (await tryAgain())) await onRetry()
    setBusy(false)
  }
  if (step.open)
    return (
      <AuthLayout title={te.heading} intro={te.body} tagline={ts.login.tagline} step="device" depth={1}>
        <DeviceStep local={local} onBack={step.back} />
      </AuthLayout>
    )
  return (
    <AuthLayout
      title={t.login.title}
      heading={ts.login.heading(t.appName)}
      tagline={ts.login.tagline}
      step="away"
      depth={0}
      foot={<DeviceLink local={local} onShow={step.show} />}
    >
      <div ref={line} data-slot="entry-away">
        <FormMessage tone="info" className="text-center text-balance">
          {offline ? te.offline : te.unreachable}
        </FormMessage>
      </div>
      <Button type="button" size="lg" busy={busy} focusableWhenDisabled onClick={() => void retry()}>
        {te.retry}
      </Button>
    </AuthLayout>
  )
}
