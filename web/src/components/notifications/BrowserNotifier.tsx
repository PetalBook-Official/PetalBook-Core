import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api } from '@/api/client'
import { keys, useSession, useUnreadCount } from '@/api/hooks'
import { appNotifyOn, browserNoticeDetails, browserNotifyState, showBrowserNotice } from '@/lib/browserNotify'
import {
  keepNotices,
  keepsNotices,
  noticesByShell,
  onAppState,
  onNoticesChanged,
  remindsByShell,
  showNotice,
  watchNotices,
} from '@/lib/shell'
import { canPush } from '@/lib/pushSubscription'
import { remindersChanged } from '@/lib/reminders'
import { browserPushState, syncBrowserPush } from '@/lib/webPush'
import { usePushPrefs } from './usePushPrefs'
import { tn } from '@/i18n/notify'
import { useReachable } from '@/components/admin/useConsolePath'
import { describeNotification, noticesOf } from './notifyText'

const MOST_READ = 20

// When the bell finds more unread than it did, what came may be an invitation to a space or a share of one: the list of
// spaces is read again. And it shows a browser notice when the bell finds more unread than it did, while nobody is looking at the page (hidden, or
// another window in front). It renders nothing; it only listens to the count the bell already keeps. The notice says how
// many came; with the person's "details" preference it says what the newest is (an event, not a problem that was there
// already: the derived problems come first in the list, so the newest event is looked for among the rest).
export function BrowserNotifier() {
  const signedIn = !!useSession().data?.user
  const count = useUnreadCount(signedIn).data
  const before = useRef<number | null>(null)
  const navigate = useNavigate()
  const qc = useQueryClient()
  const push = usePushPrefs()
  const reach = useReachable()
  // A browser that could be pushed to has its subscription brought up to date.
  const pushed = canPush() === 'yes' && push.offered.webpush === 'on'
  const details = push.details ?? browserNoticeDetails()
  useBrowserPush(push.who, pushed)
  useTakenAway(signedIn, count)
  // Reminders turned off silences the phone's own too (lib/reminders).
  const reminders = push.groups?.reminders
  useEffect(() => {
    if (reminders !== undefined) remindersChanged()
  }, [reminders])
  useEffect(() => {
    if (count === undefined) return
    const was = before.current
    before.current = count
    if (noticesByShell()) void watchNotices(appNotifyOn(), count)
    if (was === null || count <= was) return
    void qc.invalidateQueries({ queryKey: keys.spaces })
    const byShell = noticesByShell()
    // A browser that is pushed to gets the service worker's notices: the open page raises none. One where that is
    // only possible keeps its own.
    const registered = !!push.who && canPush() === 'yes' && browserPushState(push.who) === 'on'
    if (byShell ? !appNotifyOn() : registered || browserNotifyState() !== 'on') return
    if (document.visibilityState === 'visible' && document.hasFocus()) return
    const n = count - was
    if (byShell) {
      void api
        .notifications({ unread: true, limit: MOST_READ })
        .then((r) => {
          const events = r.items.filter((i) => i.at !== null).slice(0, n)
          // (A shell that is handed the reminders shows those itself.)
          const own = remindsByShell() ? events.filter((i) => i.kind !== 'todo') : events
          for (const notice of noticesOf(own, n - (events.length - own.length), count, details))
            void showNotice(reach(notice.path) === notice.path ? notice : { ...notice, path: '/notifications' })
        })
        .catch(() => undefined)
      return
    }
    if (!details) {
      showBrowserNotice(tn.browser.count(n), '', () => navigate('/notifications'))
      return
    }
    void api
      .notifications({ unread: true, limit: 1 })
      .then((r) => {
        const newest = r.items.find((i) => i.at !== null) ?? r.items[0]
        const d = newest ? describeNotification(newest) : null
        const go = () => navigate(reach(d?.to ?? '') || '/notifications')
        showBrowserNotice(d?.title ?? tn.browser.count(n), d?.body ?? '', go, newest?.id)
      })
      .catch(() => undefined)
    // Only a rise of the count shows anything.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, navigate, qc])
  return null
}

// This browser's subscription is brought up to date at each start and after a sign-in, and what the service worker says
// is heard: a press on a notice leads there in this window, and a push reads the bell again.
function useBrowserPush(who: string | null, pushed: boolean) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  useEffect(() => {
    if (who && pushed) void syncBrowserPush(who)
  }, [who, pushed])
  useEffect(() => {
    const worker = canPush() === 'yes' ? navigator.serviceWorker : null
    if (!worker) return
    const heard = (e: MessageEvent) => {
      const m = e.data as { type?: unknown; path?: unknown } | null
      // The worker asks every window first, and then one of those that answered to go there.
      if (m?.type === 'pb:ping') e.ports[0]?.postMessage(true)
      if (m?.type === 'pb:notices') readAgain(qc)
      // The browser dropped the subscription: it is made again.
      if (m?.type === 'pb:resubscribe' && who) void syncBrowserPush(who)
      if (m?.type !== 'pb:open' || typeof m.path !== 'string' || !/^\/notifications(\/|$)/.test(m.path)) return
      void navigate(m.path)
    }
    worker.addEventListener('message', heard)
    worker.startMessages?.()
    return () => worker.removeEventListener('message', heard)
  }, [navigate, qc, who])
}

const readAgain = (qc: QueryClient) => void qc.invalidateQueries({ queryKey: ['notifications'] })

const MOST_KEPT = 100
// An app that takes pushed notices off the screen is told what is still unread, at its start, as it comes back and after
// something was read; and a notice that arrived while the page is up reads the bell again.
function useTakenAway(signedIn: boolean, count: number | undefined) {
  const qc = useQueryClient()
  const [shown, setShown] = useState(0)
  useEffect(() => onNoticesChanged(() => readAgain(qc)) ?? undefined, [qc])
  useEffect(() => onAppState((active) => active && setShown((n) => n + 1)) ?? undefined, [])
  useEffect(() => {
    if (!signedIn || count === undefined || !keepsNotices()) return
    if (count === 0) return keepNotices([])
    void api
      .notifications({ unread: true, limit: MOST_KEPT })
      .then((r) => keepNotices(r.items.map((i) => i.id)))
      .catch(() => undefined)
  }, [signedIn, count, shown])
}
