// What the editor of a page does around its saves, wherever the page is edited: the events that store what was typed,
// what is said of text and versions that are not kept, and what becomes of a draft that was found.

import { useEffect, useRef, type RefObject } from 'react'
import { toast } from 'sonner'
import { ApiError, isUnauthenticated } from '@/api/client'
import { connection } from '@/api/exchange'
import type { RestorePlan, UnreadPlan } from '@/editor/draftRestore'
import type { DraftStore, StoredDraft } from '@/editor/draftStore'
import { markLetGo } from '@/editor/letGo'
import type { LiveDraft } from '@/editor/liveDraft'
import type { SaveController, SaveSnapshot } from '@/editor/saveController'
import { failureText } from '@/lib/failure'
import { inPlace } from '@/lib/place'
import { inShell } from '@/lib/shell'
import { t } from '@/i18n'

// Leaving the editor commits what was typed, which can take a moment. A slow
// one gets a notice that does not block anything (the list refreshes by itself
// when the file is written); one that fails says where the text is. `rescue`, when the browser could not keep the
// text, shows it to the person: the editor that had it is gone. What it says is over when the page is opened again.
const leftToast = (id: string) => `left-${id}`
function watchLeave(done: Promise<void>, c: SaveController, id: string, rescue: (() => void) | null, onDevice = false) {
  // Nothing was typed, or nothing is out: nothing to watch. A leave held by a header-only save is out too, and so is
  // another try for text whose save had failed.
  if (c.state !== 'storing' && c.state !== 'committing' && !c.held && !(c.state === 'error' && c.hasUnsaved())) {
    if (c.hasUnsaved() && rescue) rescue()
    else if (c.state === 'conflict' && !c.newer) toast.warning(t.editor.leftInConflict, { duration: 8000 })
    return
  }
  const toastId = `leave-${id}`
  const slow = setTimeout(() => toast.loading(t.editor.leaving, { id: toastId }), 700)
  void done.finally(() => {
    clearTimeout(slow)
    toast.dismiss(toastId)
    if (!c.left) return
    const said = { id: leftToast(id), duration: 8000 }
    const err = c.getSnapshot().error
    if (rescue && c.hasUnsaved()) return rescue()
    if (c.state === 'error') {
      // The row above an app says that there is no connection, or no engine, and its lists mark the page: neither is said
      // here. A page of the device's is not the server's to save, and what refused it says why.
      const lost = err instanceof ApiError && err.lost !== undefined
      if (inShell() && lost && (onDevice || connection.state() === 'away')) return
      // A newer version made the page meanwhile: that is said over the text (EditorSession), and again when it is opened.
      if (c.newer && (c.keptHere || !c.hasUnsaved())) return
      // An app that is too old: the same row says that too, and that what was written is on this device. Where it is not,
      // it is said here.
      if (err instanceof ApiError && err.status === 426 && (c.keptHere || !c.hasUnsaved())) return
      if (onDevice && !isUnauthenticated(err)) return void toast.error(failureText(err), said)
      // Text that never reached the server is in this browser; a draft that did
      // is the server's to write to the file.
      if (c.hasUnsaved())
        toast.error(
          isUnauthenticated(err) ? t.editor.leaveSignedOut : inPlace(t.editor.leaveFailed, t.local.leaveFailed),
          said,
        )
      else if (!isUnauthenticated(err)) toast.warning(inPlace(t.editor.leaveDrafted, t.local.leaveDrafted), said)
    } else if (c.state === 'conflict' && !(c.newer && c.keptHere)) toast.warning(t.editor.leftInConflict, said)
  })
}

// `text`: the page whose text this is, as this device keeps it (draftRef). `agreed`: the app has asked, or found nothing to
// ask about, and the browser does not ask again. `rescue`: see watchLeave.
export function useSaveEvents(
  controller: SaveController,
  opts: {
    id: string
    text: string
    agreed: RefObject<boolean>
    maySave: () => boolean
    rescue: () => (() => void) | null
    onDevice?: boolean
  },
) {
  const { id, text, agreed } = opts
  const now = useRef(opts)
  useEffect(() => {
    now.current = opts
  })
  useEffect(() => {
    controller.attach()
    toast.dismiss(leftToast(id))
    if (document.visibilityState === 'hidden') controller.noticeHidden()
    const onHidden = () => {
      if (document.visibilityState === 'hidden') {
        controller.noticeHidden()
        controller.flushKeepalive()
      } else controller.noticeVisible() // back in view: retry a failed step, or see what changed elsewhere
    }
    const onPageHide = () => controller.flushKeepalive()
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      controller.persistNow()
      if (agreed.current) return
      // Text the server has not confirmed (typed, failed, in conflict) asks
      // first. The local draft keeps it either way; a draft the server holds is
      // committed by the server itself, so closing is fine.
      if (controller.hasUnsaved() || controller.state === 'error' || controller.state === 'conflict') {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    const onOnline = () => controller.noticeOnline()
    // Save a version, as the browser's own "save page" shortcut would suggest.
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault()
        if (now.current.maySave()) void controller.commit()
      }
    }
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('beforeunload', onBeforeUnload)
    window.addEventListener('online', onOnline)
    // PetalBook answers again: what is typed goes out, within 5 seconds when every window comes back at once.
    let late: ReturnType<typeof setTimeout> | undefined
    const offBack = connection.onBack((serverWasAway) => {
      clearTimeout(late)
      late = setTimeout(onOnline, serverWasAway ? Math.random() * 5_000 : 0)
    })
    const offAway = connection.subscribe(() => {
      if (connection.state() === 'away') controller.noticeAway()
    })
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('beforeunload', onBeforeUnload)
      window.removeEventListener('online', onOnline)
      clearTimeout(late)
      offBack()
      offAway()
      window.removeEventListener('keydown', onKeyDown)
      // The person deleted this very text as they signed out in another window: it is not sent, and no message says that it
      // is kept.
      if (markLetGo(text, controller.textMark)) controller.discard()
      const done = controller.detach()
      watchLeave(done, controller, id, controller.keptHere ? null : now.current.rescue(), now.current.onDevice)
    }
  }, [controller, id, text, agreed])
}

// What is lost, or could be, as messages of their own.
export function useSaveNotices(controller: SaveController, snapshot: SaveSnapshot, id: string) {
  // Said in full once: where the bar is narrow its status is an icon alone.
  const nowhere = snapshot.state === 'error' && !controller.keptHere && controller.hasUnsaved()
  const nowhereToast = `nowhere-${id}`
  useEffect(() => {
    if (!nowhere) return
    toast.error(t.editor.save.notKept, { id: nowhereToast, description: t.editor.save.notKeptHint, duration: 12_000 })
    return () => void toast.dismiss(nowhereToast)
  }, [nowhere, nowhereToast])
  // A version that was asked for and is not made is said until it is, or until the person puts it away. (Not beside the
  // question of a conflict, which comes first.)
  const versionLost = snapshot.state === 'conflict' ? 0 : controller.versionLost
  useEffect(() => {
    if (!versionLost) return
    const said = `version-${id}-${versionLost}`
    // (It is told of every end of the message, also of the one below.)
    let away = false
    toast.error(t.editor.save.versionLost, {
      id: said,
      duration: Infinity,
      closeButton: true,
      action: { label: t.editor.save.retry, onClick: () => void controller.retryVersion() },
      onDismiss: () => {
        if (!away) controller.dismissVersion(versionLost)
      },
    })
    return () => {
      away = true
      toast.dismiss(said)
    }
  }, [controller, versionLost, id])
}

// Once, on open: show the draft that was found, or raise the conflict it implies.
export function useRestored(
  restore: RestorePlan | UnreadPlan,
  local: StoredDraft | null,
  drafts: DraftStore,
  live: LiveDraft,
  controller: SaveController,
) {
  useEffect(() => {
    switch (restore.kind) {
      case 'file':
        if (restore.dropLocal && local) drafts.clearIf(local.token)
        return
      case 'server':
        // Already on the server; the editor just shows it.
        if (restore.dropLocal && local) drafts.clearIf(local.token)
        live.bodyChanged()
        return
      case 'unread':
        // The text is what was found: nothing of it is new, and nothing goes out. (A body nobody has edited stays so.)
        if (restore.content.typed) live.setBodyText(restore.content.markdown ?? '')
        else if (restore.content.doc) live.bodyChanged()
        return
      case 'local':
        // Only in this browser: it goes to the server next. A body typed as
        // Markdown stays that text; one edited in the editor is its document.
        if (restore.content.typed) live.setBodyText(restore.content.markdown ?? '')
        else live.bodyChanged()
        controller.markDirty()
        return
      case 'conflict':
        if (restore.content.typed) live.setBodyText(restore.content.markdown ?? '')
        else live.bodyChanged()
        if (restore.dropLocal && local) drafts.clearIf(local.token)
        controller.enterConflict(restore.info, restore.unsaved)
    }
  }, [restore, local, drafts, live, controller])
}
