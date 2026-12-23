import { ApiError } from '@/api/client'
import type { SaveSnapshot } from '@/editor/saveController'
import { t } from '@/i18n'
import { tu } from '@/i18n/usage'
import { fileTooLargeText } from '@/lib/fileTooLarge'
import { relativeTime } from '@/lib/time'

// What stands for a state of saving: one icon, its tone, one sentence and at most one thing to do. A cloud is a server;
// on the person's own computer (`local`) there is none, and the icons are this device's. The shape tells offline from a
// failure and from the rest, not the color.

export type SaveIcon =
  | 'cloud-check'
  | 'cloud-upload'
  | 'cloud-off'
  | 'cloud-alert'
  | 'laptop-minimal-check'
  | 'laptop-minimal'
  | 'triangle-alert'

export interface SaveLook {
  icon: SaveIcon
  tone: 'muted' | 'warning' | 'destructive'
  text: string
  action?: 'retry' | 'resolve'
}

export function saveLook({
  snapshot,
  draftSafe,
  savedAt,
  local,
  now = Date.now(),
}: {
  snapshot: SaveSnapshot
  // The server (or the engine) holds everything that was typed.
  draftSafe: boolean
  savedAt: string
  local: boolean
  now?: number
}): SaveLook {
  const s = local ? { ...t.editor.save, ...t.local.save } : t.editor.save
  // A server's clock that runs ahead counts as now.
  const when = () => relativeTime(Date.parse(savedAt) > now ? new Date(now).toISOString() : savedAt, now)
  const look = (
    server: SaveIcon,
    here: SaveIcon,
    tone: SaveLook['tone'],
    text: string,
    action?: SaveLook['action'],
  ) => ({
    icon: local ? here : server,
    tone,
    text,
    ...(action ? { action } : {}),
  })
  const sending = (text: string) => look('cloud-upload', 'laptop-minimal', 'muted', text)
  const failed = (tone: SaveLook['tone'], text: string, action?: SaveLook['action']) =>
    look('cloud-alert', 'triangle-alert', tone, text, action)
  const off = (text: string) => look('cloud-off', 'triangle-alert', 'warning', text, 'retry')

  switch (snapshot.state) {
    case 'saved':
      return look('cloud-check', 'laptop-minimal-check', 'muted', s.upToDate(when()))
    case 'drafted':
      return look('cloud-check', 'laptop-minimal-check', 'muted', s.draftKept(when()))
    case 'dirty':
    case 'storing':
      return sending(s.sending)
    case 'committing':
      return sending(s.versioning)
    case 'conflict':
      return failed('warning', s.conflicted, 'resolve')
    case 'error': {
      const e = snapshot.error
      const code = e instanceof ApiError ? e.code : ''
      if (code === 'network') return off(draftSafe ? s.noNetworkDrafted : s.noNetwork)
      // The space follows a remote that cannot be reached: the commit was refused, the draft is untouched.
      if (e instanceof ApiError && code === 'unavailable') {
        const u = local ? { ...t.remote.unavailable, ...t.local } : t.remote.unavailable
        const hint = draftSafe ? u.commitDraftHint : u.commitLocalHint
        return off(e.serverMessage ? t.fmt.note(hint, e.serverMessage) : hint)
      }
      if (e instanceof ApiError && e.status === 401) return failed('destructive', s.signInAgain, 'retry')
      // The space is read only over a quota: a version is refused, the text stays as a draft.
      if (code === 'quota_exceeded') return failed('warning', draftSafe ? tu.readOnly.refused : tu.readOnly.draftKept)
      const big = fileTooLargeText(e)
      if (big) return failed('destructive', big, 'retry')
      const text = draftSafe ? s.failedDrafted : s.failed
      return failed('destructive', e?.message ? t.fmt.note(text, e.message) : text, 'retry')
    }
  }
}
