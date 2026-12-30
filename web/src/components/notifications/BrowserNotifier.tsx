import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '@/api/client'
import { keys, useSession, useUnreadCount } from '@/api/hooks'
import { appNotifyOn, browserNoticeDetails, browserNotifyState, showBrowserNotice } from '@/lib/browserNotify'
import { noticesByShell, remindsByShell, showNotice, watchNotices } from '@/lib/shell'
import { tn } from '@/i18n/notify'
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
  useEffect(() => {
    if (count === undefined) return
    const was = before.current
    before.current = count
    if (noticesByShell()) void watchNotices(appNotifyOn(), count)
    if (was === null || count <= was) return
    void qc.invalidateQueries({ queryKey: keys.spaces })
    const byShell = noticesByShell()
    if (byShell ? !appNotifyOn() : browserNotifyState() !== 'on') return
    if (document.visibilityState === 'visible' && document.hasFocus()) return
    const n = count - was
    if (byShell) {
      void api
        .notifications({ unread: true, limit: MOST_READ })
        .then((r) => {
          const events = r.items.filter((i) => i.at !== null).slice(0, n)
          // (A shell that is handed the reminders shows those itself.)
          const own = remindsByShell() ? events.filter((i) => i.kind !== 'todo') : events
          for (const notice of noticesOf(own, n - (events.length - own.length), count, browserNoticeDetails()))
            void showNotice(notice)
        })
        .catch(() => undefined)
      return
    }
    if (!browserNoticeDetails()) {
      showBrowserNotice(tn.browser.count(n), '', () => navigate('/notifications'))
      return
    }
    void api
      .notifications({ unread: true, limit: 1 })
      .then((r) => {
        const newest = r.items.find((i) => i.at !== null) ?? r.items[0]
        const d = newest ? describeNotification(newest) : null
        showBrowserNotice(d?.title ?? tn.browser.count(n), d?.body ?? '', () => {
          navigate(d?.to || '/notifications')
        })
      })
      .catch(() => undefined)
  }, [count, navigate, qc])
  return null
}
