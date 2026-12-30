import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { keys } from '@/api/hooks'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Switch } from '@/components/ui/switch'
import { SettingsRow } from '@/components/settings/SettingsParts'
import {
  appNotifyOn,
  browserNoticeDetails,
  browserNotifyState,
  disableBrowserNotify,
  enableBrowserNotify,
  setAppNotify,
  setBrowserNoticeDetails,
  type BrowserNotifyState,
} from '@/lib/browserNotify'
import { watchNotices } from '@/lib/shell'
import { tn } from '@/i18n/notify'
import { Reveal } from '@/components/ui/motion'

// The opt-in for browser notifications, in the preferences. Switching it on first says what is about to happen, and only
// then asks the browser, so its own prompt is never a surprise; a refusal is explained, with the way out.
export function BrowserNotifySetting() {
  const [state, setState] = useState<BrowserNotifyState>(browserNotifyState)
  const [asking, setAsking] = useState(false)
  const blocked = state === 'unsupported' || state === 'insecure' || state === 'denied'
  const note =
    state === 'unsupported'
      ? tn.browser.unsupported
      : state === 'insecure'
        ? tn.browser.insecure
        : state === 'denied'
          ? tn.browser.denied
          : null
  return (
    <>
      <SettingsRow inline title={tn.browser.heading} help={tn.browser.help} controlId="pref-browser-notify">
        <div className="flex flex-col items-end gap-1 @max-xl:items-start">
          <Switch
            id="pref-browser-notify"
            checked={state === 'on'}
            disabled={blocked}
            onCheckedChange={(on) => (on ? setAsking(true) : setState(disableBrowserNotify()))}
          />
          <span className="text-xs text-muted-foreground" data-slot="browser-notify-state">
            {state === 'on' ? tn.browser.on : tn.browser.off}
          </span>
        </div>
      </SettingsRow>
      <Details open={state === 'on'} help={tn.browser.detailsHelp} />
      <Reveal open={!!note}>
        <p role="status" className="-mt-2 px-1 text-xs text-muted-foreground">
          {note}
        </p>
      </Reveal>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tn.browser.pre.title}</AlertDialogTitle>
            <AlertDialogDescription>{tn.browser.pre.body}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tn.browser.pre.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void enableBrowserNotify().then(setState)}>
              {tn.browser.pre.continue}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

// Whether a notice says what it is about.
function Details({ open, help }: { open: boolean; help: string }) {
  const [details, setDetails] = useState(browserNoticeDetails)
  return (
    <Reveal open={open} edge>
      <SettingsRow inline title={tn.browser.details} help={help} controlId="pref-browser-notify-details">
        <Switch
          id="pref-browser-notify-details"
          checked={details}
          onCheckedChange={(on) => {
            setBrowserNoticeDetails(on)
            setDetails(on)
          }}
        />
      </SettingsRow>
    </Reveal>
  )
}

// The same in an app whose shell shows notices: nothing is asked first, and the system has a setting of its own.
export function AppNotifySetting() {
  const [on, setOn] = useState(appNotifyOn)
  const qc = useQueryClient()
  return (
    <>
      <SettingsRow inline title={tn.app.heading} help={tn.app.help} controlId="pref-app-notify">
        <Switch
          id="pref-app-notify"
          checked={on}
          onCheckedChange={(next) => {
            setAppNotify(next)
            setOn(next)
            // The shell looks for itself while no window is open. (Before the bell has a count, BrowserNotifier says it.)
            const unread = qc.getQueryData<number>(keys.unread)
            if (unread !== undefined) void watchNotices(next, unread)
          }}
        />
      </SettingsRow>
      <Details open={on} help={tn.app.detailsHelp} />
    </>
  )
}
