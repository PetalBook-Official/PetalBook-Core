import { AlertTriangle, Check, CircleDashed, CircleDot, CloudOff, Loader2, Lock, LogIn, RotateCw } from 'lucide-react'
import { ApiError } from '@/api/client'
import type { SaveSnapshot } from '@/editor/saveController'
import { t } from '@/i18n'
import { tu } from '@/i18n/usage'
import { fileTooLargeShort, fileTooLargeText } from '@/lib/fileTooLarge'
import { inPlace } from '@/lib/place'

const quiet = 'inline-flex items-center gap-1 text-xs text-muted-foreground'

// Where the person's text is: typed and only in this browser (unsaved), on the
// server as a draft, written to the page as a version, or not getting through
// (offline or error, with a retry), or in conflict. Each state has its own
// icon and words, so it does not depend on color.
// `draftSafe`: the server holds everything that was typed (nothing is only in this browser).
// `kept`: the browser's copy has it; not when its storage refused it, and then the open page alone does.
export function SaveIndicator({
  snapshot,
  draftSafe,
  kept,
  onRetry,
  onOpenConflict,
}: {
  snapshot: SaveSnapshot
  draftSafe: boolean
  kept: boolean
  onRetry: () => void
  onOpenConflict: () => void
}) {
  const s = t.editor.save
  switch (snapshot.state) {
    case 'saved':
      return (
        <span role="status" className={quiet}>
          <Check className="size-3.5" />
          {s.saved}
        </span>
      )
    case 'drafted':
      return (
        <span role="status" className={quiet} title={inPlace(s.draftedHint, t.local.draftedHint)}>
          <CircleDashed className="size-3.5" />
          {s.drafted}
        </span>
      )
    case 'storing':
      return (
        <span role="status" className={quiet}>
          <Loader2 className="size-3.5 animate-spin" />
          {s.storing}
        </span>
      )
    case 'committing':
      return (
        <span role="status" className={quiet}>
          <Loader2 className="size-3.5 animate-spin" />
          {s.committing}
        </span>
      )
    case 'dirty':
      return (
        <span role="status" className={quiet}>
          <CircleDot className="size-3.5" />
          {s.dirty}
        </span>
      )
    case 'error': {
      const e = snapshot.error
      const signedOut = e instanceof ApiError && e.status === 401
      const offline = e instanceof ApiError && e.code === 'network'
      // What was typed is on this page alone: more urgent than why it was refused.
      const lost = !kept && !draftSafe
      // The space follows a remote that cannot be reached: the commit was refused,
      // the draft is untouched. Said as what it is, not as a failed save.
      if (!lost && e instanceof ApiError && e.code === 'unavailable') {
        const u = t.remote.unavailable
        return (
          <button
            type="button"
            onClick={onRetry}
            title={
              e.serverMessage
                ? t.fmt.note(draftSafe ? u.commitDraftHint : u.commitLocalHint, e.serverMessage)
                : draftSafe
                  ? u.commitDraftHint
                  : u.commitLocalHint
            }
            role="alert"
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-warning hover:bg-warning/10"
          >
            <CloudOff className="size-3.5" />
            {t.fmt.note(draftSafe ? u.commitDraft : u.commitLocal, s.retry)}
          </button>
        )
      }
      // The space is read only over a quota: a version is refused, the text stays as a draft. Said as what it is.
      if (!lost && e instanceof ApiError && e.code === 'quota_exceeded') {
        return (
          <span
            role="alert"
            data-slot="read-only-draft"
            title={tu.readOnly.draftTitle}
            className="inline-flex max-w-[45vw] min-w-0 items-center gap-1 text-xs text-warning sm:max-w-none"
          >
            <Lock className="size-3.5 shrink-0" />
            <span className="truncate">{draftSafe ? tu.readOnly.refused : tu.readOnly.draftKept}</span>
          </span>
        )
      }
      // A file over the limit: the text is not lost, it stays here; saying so is the message.
      const big = lost ? null : fileTooLargeShort(e)
      if (big) {
        return (
          <button
            type="button"
            onClick={onRetry}
            title={fileTooLargeText(e)}
            role="alert"
            data-slot="file-too-large"
            // On a phone the bar is narrow: the words are cut short there rather than pushing the page sideways, and
            // the button is tall enough for a finger.
            className="inline-flex max-w-[45vw] min-w-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-destructive hover:bg-destructive/10 touch-hit-y sm:max-w-none"
          >
            <AlertTriangle className="size-3.5 shrink-0" />
            <span className="truncate">{t.fmt.note(big, s.retry)}</span>
          </button>
        )
      }
      const Icon = signedOut ? LogIn : offline ? CloudOff : RotateCw
      return (
        <button
          type="button"
          onClick={onRetry}
          title={lost ? s.notKeptHint : e?.message}
          role="alert"
          className="inline-flex max-w-[45vw] min-w-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-destructive hover:bg-destructive/10 sm:max-w-none"
        >
          <Icon className="size-3.5 shrink-0" />
          <span className="truncate">
            {t.fmt.note(signedOut ? s.signedOut : lost ? s.notKept : offline ? s.offline : s.error, s.retry)}
          </span>
        </button>
      )
    }
    case 'conflict':
      return (
        <button
          type="button"
          onClick={onOpenConflict}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-warning hover:bg-warning/10"
        >
          <AlertTriangle className="size-3.5" />
          {s.conflict}
        </button>
      )
  }
}
