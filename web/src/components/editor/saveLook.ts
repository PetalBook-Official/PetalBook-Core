import { ApiError } from '@/api/client'
import type { SaveSnapshot } from '@/editor/saveController'
import { t } from '@/i18n'
import { tgu } from '@/i18n/guests'
import { tk } from '@/i18n/kept'
import { tps } from '@/i18n/pageSharing'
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
  // The state in short, without the time: a name that stands on the page for hours must not say "just now".
  name?: string
  action?: 'retry' | 'resolve'
  // The device is full: the page about what takes the room is offered too.
  storage?: boolean
}

// A save failed, and neither the server nor this device's storage has all of what was typed. Text that is only on its
// way is no alarm: a server that answers has it after the next pause.
export function textLost(snapshot: SaveSnapshot, draftSafe: boolean, kept: boolean): boolean {
  return !kept && !draftSafe && snapshot.state === 'error'
}

// The refusal of a full space as somebody with only a link or a page gets it: with no quota and no number.
function fullForOutsider(e: ApiError): boolean {
  const code = e.code as string
  if (code === 'space_full') return !!e.serverMessage && !/\d/.test(e.serverMessage)
  return code === 'quota_exceeded' && !!e.body && !(e.body as { quota?: string }).quota
}

export function saveLook({
  snapshot,
  draftSafe,
  kept,
  savedAt,
  local,
  device = false,
  headerBroken = false,
  trying = false,
  away = false,
  now = Date.now(),
}: {
  snapshot: SaveSnapshot
  // The server (or the engine) holds everything that was typed.
  draftSafe: boolean
  // This device's storage has the text too.
  kept: boolean
  savedAt: string
  local: boolean
  // The page is with the engine in the app (lib/deviceSides), which sends it: what is saved is on this device.
  device?: boolean
  // The source view has a header that cannot be read: what depends on it is not sent (source/useSourceView).
  headerBroken?: boolean
  // Another try after a failure is out.
  trying?: boolean
  // The server cannot be reached, whether or not anything waits for it.
  away?: boolean
  now?: number
}): SaveLook {
  const s = local
    ? { ...t.editor.save, ...t.local.save }
    : device
      ? { ...t.editor.save, ...tk.save.failing }
      : t.editor.save
  // A server's clock that runs ahead counts as now.
  const when = () => relativeTime(Date.parse(savedAt) > now ? new Date(now).toISOString() : savedAt, now)
  const look = (
    server: SaveIcon,
    here: SaveIcon,
    tone: SaveLook['tone'],
    text: string,
    action?: SaveLook['action'],
  ) => ({
    icon: local || device ? here : server,
    tone,
    text,
    ...(action ? { action } : {}),
  })
  const sending = (text: string) => look('cloud-upload', 'laptop-minimal', 'muted', text)
  const failed = (tone: SaveLook['tone'], text: string, action?: SaveLook['action']) =>
    look('cloud-alert', 'triangle-alert', tone, text, action)
  // Only of a server that cannot be reached, or an engine that does not answer.
  const off = (text: string) => look('cloud-off', 'triangle-alert', 'warning', text, 'retry')

  // What was typed is on the open page alone: more urgent than why it was refused, and no sentence may say otherwise.
  // The engine in the app has no room on the device (507): another try by itself changes nothing.
  if (snapshot.state === 'error' && snapshot.error instanceof ApiError && snapshot.error.code === 'device_full')
    return {
      ...failed(
        textLost(snapshot, draftSafe, kept) ? 'destructive' : 'warning',
        draftSafe ? s.deviceFullDrafted : s.deviceFull,
        'retry',
      ),
      storage: true,
    }

  if (textLost(snapshot, draftSafe, kept))
    return look('triangle-alert', 'triangle-alert', 'destructive', t.fmt.labeled(s.notKept, s.notKeptHint), 'retry')

  // The controller knows nothing of this text, and may well say "saved".
  if (headerBroken && snapshot.state !== 'error' && snapshot.state !== 'conflict')
    return failed('warning', s.headerBroken)

  if (device && (snapshot.state === 'saved' || snapshot.state === 'drafted'))
    return {
      icon: away ? 'cloud-off' : 'cloud-upload',
      tone: 'muted',
      text: tk.save.saved(when()),
      name: tk.save.savedName,
    }

  if (away && !local && !device) {
    if (snapshot.state === 'saved')
      return { ...off(s.offlineUpToDate(when())), name: s.offlineUpToDateName, action: undefined }
    if (snapshot.state === 'drafted')
      return { ...off(s.offlineDrafted(when())), name: s.offlineDraftedName, action: undefined }
    if (snapshot.state === 'committing') return off(s.noNetworkDrafted)
    if (kept && (snapshot.state === 'dirty' || snapshot.state === 'storing')) return off(s.noNetwork)
  }

  switch (snapshot.state) {
    case 'saved':
      return { ...look('cloud-check', 'laptop-minimal-check', 'muted', s.upToDate(when())), name: s.upToDateName }
    case 'drafted':
      return { ...look('cloud-check', 'laptop-minimal-check', 'muted', s.draftKept(when())), name: s.draftKeptName }
    case 'dirty':
    case 'storing':
      return sending(kept ? s.sending : s.sendingUnkept)
    case 'committing':
      return sending(s.versioning)
    case 'conflict':
      return failed('warning', s.conflicted, 'resolve')
    case 'error': {
      const e = snapshot.error
      // The controller tries again by itself.
      if (snapshot.again && trying)
        return look('cloud-upload', 'laptop-minimal', 'warning', draftSafe ? s.tryingDrafted : s.trying, 'retry')
      if (snapshot.again === 'offline') return off(draftSafe ? s.noNetworkDrafted : s.noNetwork)
      // The budget of who edits a shared page: its time is known, and longer than that of a fault.
      if (e instanceof ApiError && e.code === 'link_limit') return failed('warning', tps.editing.limit, 'retry')
      // Without an account: no place to edit, for now.
      if (e instanceof ApiError && e.code === 'guest_limit') {
        const full = (e.body as { reason?: string } | undefined)?.reason === 'full'
        return failed('warning', full ? tgu.page.limit.full : tgu.page.limit.place, 'retry')
      }
      if (e instanceof ApiError && e.code === 'captcha_required') return failed('warning', tgu.page.resume, 'retry')
      if (snapshot.again) return failed('warning', draftSafe ? s.waitingDrafted : s.waiting, 'retry')
      const code = e instanceof ApiError ? e.code : ''
      // A 5xx is an answer: the network is there, whatever failed behind it.
      const fault = e instanceof ApiError && (e.answered ?? e.status) >= 500
      if (code === 'network' && !fault) return off(draftSafe ? s.noNetworkDrafted : s.noNetwork)
      // The space follows a remote that cannot be reached: the commit was refused, the draft is untouched.
      if (e instanceof ApiError && code === 'unavailable') {
        const u = local ? { ...t.remote.unavailable, ...t.local } : t.remote.unavailable
        const hint = draftSafe ? u.commitDraftHint : u.commitLocalHint
        return failed('warning', e.serverMessage ? t.fmt.note(hint, e.serverMessage) : hint, 'retry')
      }
      if (e instanceof ApiError && e.status === 401) return failed('destructive', s.signInAgain, 'retry')
      // Full, to somebody who has only a link or one page.
      if (e instanceof ApiError && fullForOutsider(e))
        return failed('warning', kept ? t.editor.save.fullKept(e.message) : e.message)
      // The space is read only over a quota: a version is refused, the text stays as a draft.
      if (code === 'quota_exceeded') return failed('warning', draftSafe ? tu.readOnly.refused : tu.readOnly.draftKept)
      // On a page that is shared: what cannot be stored from outside.
      if (code === 'share_reference') return failed('destructive', tps.editing.reference, 'retry')
      if (code === 'guest_content') return failed('destructive', tgu.page.content, 'retry')
      const big = fileTooLargeText(e)
      if (big) return failed('destructive', big, 'retry')
      // One that another try does not change: it is not sent again by itself, and no sentence may say it is.
      if (code === 'newer') return failed('warning', t.fmt.note(draftSafe ? s.failedDrafted : s.newerKept, e!.message))
      if (fault) return failed('warning', draftSafe ? s.failedDrafted : s.faultKept, 'retry')
      const text = draftSafe ? s.failedDrafted : s.failed
      return failed('destructive', e?.message ? t.fmt.note(text, e.message) : text, 'retry')
    }
  }
}
