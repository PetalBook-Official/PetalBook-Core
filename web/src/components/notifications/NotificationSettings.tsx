import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { keys, useSession } from '@/api/hooks'
import { PUSH_GROUPS } from '@/api/types'
import { SectionSkeleton } from '@/components/skeletons'
import { SettingsRow, SettingsRows, SettingsSection } from '@/components/settings/SettingsParts'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { Switch } from '@/components/ui/switch'
import {
  appNotifyOn,
  lastNoticesState,
  rememberNoticesState,
  browserNoticeDetails,
  browserNotifyState,
  disableBrowserNotify,
  enableBrowserNotify,
  setAppNotify,
  setBrowserNotify,
  setBrowserNoticeDetails,
} from '@/lib/browserNotify'
import { recall, remember, SITE_PLACE } from '@/lib/known'
import { canPush } from '@/lib/pushSubscription'
import {
  askedAboutNotices,
  browserPushState,
  browserPushWorking,
  disableBrowserPush,
  enableBrowserPush,
  onBrowserPush,
} from '@/lib/webPush'
import {
  enablePush,
  inShell,
  noticesByShell,
  onAppState,
  openReminderSettings,
  pushesByShell,
  pushState,
  remindsByShell,
  watchNotices,
  noticesState,
  onAppFocus,
  onNoticesState,
  tellsNoticesState,
  type NoticesState,
  type PushState,
} from '@/lib/shell'
import { SECTION_STACK_Y } from '@/lib/density'
import { tn } from '@/i18n/notify'
import { usePushPrefs, useSetPushPrefs, type PushHeld } from './usePushPrefs'

// Settings, Notifications: the notices of this device first, then what the server tells every device of.
export function NotificationSettings() {
  const push = usePushPrefs()
  const session = useSession().data
  // The notices of an open page or of a running desktop app, where nothing else says whether they name who and what.
  const [open, setOpen] = useState(() => (noticesByShell() ? appNotifyOn() : browserNotifyState() === 'on'))
  if (!session || push.pending) return <SectionSkeleton />
  return (
    <div className={SECTION_STACK_Y}>
      <DeviceNotices push={push} open={open} onOpenNotices={setOpen} />
      {push.groups !== null && <Groups push={push} />}
    </div>
  )
}

function DeviceNotices({
  push,
  open,
  onOpenNotices,
}: {
  push: PushHeld
  open: boolean
  onOpenNotices: (on: boolean) => void
}) {
  const here = canPush()
  let row
  if (pushesByShell()) row = <AppPush who={push.who} />
  else if (noticesByShell()) row = <AppNotices onChange={onOpenNotices} />
  else if (inShell()) return null
  else if (push.who !== null && here === 'homeScreen') row = <HomeScreen />
  else if (push.who !== null && here === 'yes' && push.offered.webpush === 'on')
    row = <BrowserPush who={push.who} onChange={onOpenNotices} />
  else
    row = (
      <PageNotices
        who={push.who}
        notOffered={here === 'yes' && push.offered.webpush === 'off'}
        onChange={onOpenNotices}
      />
    )
  return (
    <SettingsSection title={tn.push.device}>
      <SettingsRows>
        {row}
        {push.groups === null && <LocalDetails open={open} />}
      </SettingsRows>
    </SettingsSection>
  )
}

const ID = 'pref-notices'

function HomeScreen() {
  return (
    <SettingsRow inline title={tn.push.heading} help={tn.push.homeScreen}>
      {null}
    </SettingsRow>
  )
}

// This browser, pushed to also while the app is closed. Where it is not, and notices of an open page are on or are
// all that is left (subscribing was refused), those have their own row below: nobody loses them unsaid.
function BrowserPush({ who, onChange }: { who: string; onChange: (on: boolean) => void }) {
  const read = () => ({ state: browserPushState(who), working: browserPushWorking() })
  const [{ state, working }, setHeld] = useState(read)
  // The subscription is also made without a press here: at the start, and after the bell's question.
  useEffect(() => {
    const again = () => setHeld(read())
    again()
    return onBrowserPush(again)
    // `read` is of this person.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [who])
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState(false)
  const run = (work: Promise<unknown>) => {
    setBusy(true)
    setRefused(false)
    void work
      .catch(() => {
        setRefused(true)
        toast.error(tn.push.failed)
      })
      .finally(() => {
        setHeld(read())
        setBusy(false)
      })
  }
  const on = state === 'on'
  // (Not while the subscription is still being made.)
  const page = !on && (refused || (!working && browserNotifyState() === 'on'))
  return (
    <>
      <SettingsRow
        inline
        title={tn.push.heading}
        help={on ? tn.push.on : state === 'denied' ? tn.push.denied : tn.push.off}
      >
        {state !== 'denied' && (
          <Button
            id={ID}
            type="button"
            variant={on ? 'outline' : 'default'}
            busy={busy && (on ? tn.push.disable : tn.push.enable)}
            onClick={() => {
              if (on) {
                disableBrowserNotify()
                run(disableBrowserPush(who))
              } else {
                setBrowserNotify(true)
                run(enableBrowserPush(who))
              }
            }}
          >
            {on ? tn.push.disable : tn.push.enable}
          </Button>
        )}
      </SettingsRow>
      {page && <PageNotices id="pref-page-notices" who={who} notOffered={false} onChange={onChange} />}
    </>
  )
}

// A browser without push, or a server that offers none: notices while a page is open.
function PageNotices({
  who,
  notOffered,
  onChange,
  id = ID,
}: {
  who: string | null
  notOffered: boolean
  onChange: (on: boolean) => void
  id?: string
}) {
  const [state, setState] = useState(browserNotifyState)
  const on = state === 'on'
  const help = {
    unsupported: tn.browser.unsupported,
    insecure: tn.browser.insecure,
    denied: tn.push.denied,
    on: tn.browser.onWhileOpen,
    off: notOffered ? tn.push.notOffered : tn.push.off,
  }[state]
  const to = (next: typeof state) => {
    setState(next)
    onChange(next === 'on')
  }
  return (
    <SettingsRow inline title={tn.browser.heading} help={help}>
      {(state === 'on' || state === 'off') && (
        <Button
          id={id}
          type="button"
          variant={on ? 'outline' : 'default'}
          onClick={() => {
            if (on) return to(disableBrowserNotify())
            if (who) askedAboutNotices(who)
            void enableBrowserNotify().then(to)
          }}
        >
          {on ? tn.push.disable : tn.push.enable}
        </Button>
      )}
    </SettingsRow>
  )
}

// What the system does with the app's notices, where the shell says: what it said last until it has answered, then
// asked again each time the app comes to the front, and as it tells by itself.
function useNoticesState(): NoticesState | null {
  const [state, setState] = useState(() => (tellsNoticesState() ? lastNoticesState() : null))
  useEffect(() => {
    if (!tellsNoticesState()) return
    let gone = false
    // An answer that was asked for before the shell told by itself is older than what it told.
    let told = 0
    const took = (next: NoticesState) => {
      if (gone) return
      rememberNoticesState(next)
      setState(next)
    }
    const ask = () => {
      const at = told
      void noticesState().then((next) => next && at === told && took(next))
    }
    ask()
    const off = [
      onNoticesState((next) => {
        told++
        took(next)
      }),
      onAppFocus((focused) => focused && ask()),
      onAppState((active) => active && ask()),
    ]
    // A shell that sends neither leaves it to the window's own focus.
    const own = !off[1] && !off[2]
    if (own) window.addEventListener('focus', ask)
    return () => {
      gone = true
      off.forEach((stop) => stop?.())
      if (own) window.removeEventListener('focus', ask)
    }
  }, [])
  return state
}

// A desktop app, whose shell shows notices while it runs: nothing is asked first.
function AppNotices({ onChange }: { onChange: (on: boolean) => void }) {
  const [on, setOn] = useState(appNotifyOn)
  const qc = useQueryClient()
  const system = useNoticesState()
  return (
    <SettingsRow
      inline
      title={tn.app.heading}
      help={system === 'off' ? tn.push.refused : undefined}
      controlId="pref-app-notify"
    >
      <Switch
        id="pref-app-notify"
        checked={on}
        onCheckedChange={(next) => {
          setAppNotify(next)
          setOn(next)
          onChange(next)
          // The shell looks for itself while no window is open. (Before the bell has a count, BrowserNotifier says it.)
          const unread = qc.getQueryData<number>(keys.unread)
          if (unread !== undefined) void watchNotices(next, unread)
        }}
      />
    </SettingsRow>
  )
}

const STATES: readonly PushState[] = ['on', 'off', 'unasked', 'unavailable']
const lastState = (who: string) => STATES.find((s) => recall(who, SITE_PLACE)[`push.device.${s}`] === true) ?? null

// A phone's app, which registers itself: the page asks how it stands, and asks again as the app comes back.
function AppPush({ who }: { who: string | null }) {
  const [state, setState] = useState<PushState | null>(() => (who ? lastState(who) : null))
  const [busy, setBusy] = useState(false)
  const took = (next: PushState | null) => {
    if (next === null) return
    setState(next)
    if (who) remember(who, SITE_PLACE, Object.fromEntries(STATES.map((s) => [`push.device.${s}`, s === next])))
  }
  useEffect(() => {
    const ask = () => void pushState().then(took)
    ask()
    return onAppState((active) => active && ask()) ?? undefined
    // `took` is of this person.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [who])
  if (state === null) return null
  const help = {
    on: tn.push.on,
    off: tn.push.refused,
    unasked: tn.push.off,
    unavailable: tn.push.unavailable,
  }[state]
  return (
    <SettingsRow inline title={tn.push.heading} help={help}>
      {state === 'unasked' && (
        <Button
          id={ID}
          type="button"
          busy={busy && tn.push.enable}
          onClick={() => {
            setBusy(true)
            void enablePush()
              .then(took)
              .finally(() => setBusy(false))
          }}
        >
          {tn.push.enable}
        </Button>
      )}
      {state === 'off' && remindsByShell() && (
        <Button id={ID} type="button" variant="outline" onClick={() => openReminderSettings('notices')}>
          {tn.push.settings}
        </Button>
      )}
    </SettingsRow>
  )
}

// What every device of the person is told of.
function Groups({ push }: { push: PushHeld }) {
  const set = useSetPushPrefs()
  return (
    <SettingsSection title={tn.push.groupsHeading} help={`${tn.push.groupsHelp} ${tn.push.detailsHelp}`}>
      <SettingsRows>
        {PUSH_GROUPS.map((g) => (
          <SettingsRow inline key={g} title={tn.push.groups[g]} controlId={`pref-push-${g}`}>
            <Switch
              id={`pref-push-${g}`}
              checked={push.groups![g]}
              onCheckedChange={(on) => set.mutate({ groups: { [g]: on } })}
            />
          </SettingsRow>
        ))}
        {push.details !== null && (
          <SettingsRow inline title={tn.push.details} controlId="pref-notify-details">
            <Switch
              id="pref-notify-details"
              checked={push.details}
              onCheckedChange={(on) => set.mutate({ details: on })}
            />
          </SettingsRow>
        )}
      </SettingsRows>
    </SettingsSection>
  )
}

// Without the server's choices (no accounts): whether a notice of this device names who and what.
function LocalDetails({ open }: { open: boolean }) {
  const [details, setDetails] = useState(browserNoticeDetails)
  return (
    <Reveal open={open} edge>
      <SettingsRow inline title={tn.push.details} controlId="pref-notify-details">
        <Switch
          id="pref-notify-details"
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
