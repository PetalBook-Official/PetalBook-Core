import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError, spaceApi } from '@/api/client'
import {
  invalidateListings,
  keys,
  useActiveSpace,
  usePage,
  useSession,
  useSpacePermissions,
  useUrls,
} from '@/api/hooks'
import { docToMarkdown } from '@/markdown'
import { draftRefFor, loadDraft } from '@/editor/draftStore'
import { recoverDraft } from '@/editor/recoverDraft'
import { Button } from '@/components/ui/button'
import { ErrorState, PageFallback } from '@/components/common'
import { EditorSession } from '@/components/editor/EditorSession'
import { TopBar } from '@/components/layout/TopBar'
import { failureText } from '@/lib/failure'
import { t } from '@/i18n'

// The editor's loader: reads the page, shows its state while it loads or when it cannot be read, and opens one
// editor session per page.
export function EditorHost({ space, id }: { space: string; id: string }) {
  const urls = useUrls()
  // Local drafts belong to a person: `local` in single-user mode.
  const userId = useSession().data?.user?.id ?? 'local'
  const { data, isPending, error, refetch } = usePage(space, id)
  const qc = useQueryClient()
  const { write } = useSpacePermissions()
  const { resolving } = useActiveSpace()
  // Counts the times `write` came on while this page was open: each starts a new editor session.
  const [gained, setGained] = useState(0)
  const wrote = useRef<boolean | null>(null)
  useEffect(() => {
    if (resolving) return
    const before = wrote.current
    wrote.current = write
    if (before !== false || !write) return
    // Gaining `write` while a page is open: the page is read again and the editor
    // opens afresh, so the draft this person has (here, on the server) is weighed
    // and offered as on any normal open. The viewer's session never looked at it,
    // and switching a live editor on must not look like typing.
    let live = true
    void qc.resetQueries({ queryKey: keys.page(space, id) }).then(() => live && setGained((n) => n + 1))
    return () => {
      live = false
    }
  }, [write, resolving, qc, space, id])

  if (isPending) {
    return (
      <>
        <TopBar />
        <PageFallback />
      </>
    )
  }
  if (error || !data) {
    const missing = error instanceof ApiError && error.code === 'not_found'
    // Whatever was typed here and never saved is kept: offer it back.
    if (missing) return <MissingPage space={space} id={id} userId={userId} />
    return (
      <>
        <TopBar />
        <div className="py-24 text-center">
          <ErrorState
            message={t.fmt.labelled(t.editor.loadFailed, error?.message ?? '')}
            onRetry={() => void refetch()}
          />
          <Link to={urls.recent()} className="text-sm text-brand underline underline-offset-4">
            {t.editor.backToList}
          </Link>
        </div>
      </>
    )
  }
  // One session per page id. It reads `data` once: later cache updates must
  // never reset what the person is typing.
  return <EditorSession key={`${userId}/${space}/${data.id}/${gained}`} space={space} userId={userId} initial={data} />
}

function MissingPage({ space, id, userId }: { space: string; id: string; userId: string }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const urls = useUrls()
  const { write } = useSpacePermissions()
  const [ref] = useState(() => draftRefFor(userId, space, id))
  // Putting text back makes a page: only for someone who may.
  const [draft] = useState(() => (write ? loadDraft(ref) : null))
  const [busy, setBusy] = useState(false)
  const preview = (() => {
    if (draft?.bodyText !== undefined) return draft.bodyText.slice(0, 400)
    if (!draft?.bodyJson) return ''
    try {
      return docToMarkdown(draft.bodyJson).slice(0, 400)
    } catch {
      return ''
    }
  })()

  const recover = async () => {
    if (!draft) return
    setBusy(true)
    try {
      const page = await recoverDraft(ref, draft, {
        create: (input) => spaceApi(space).createPage(input),
        toMarkdown: docToMarkdown,
      })
      void invalidateListings(qc, space)
      toast.success(t.editor.recovered)
      navigate(urls.page(page.id), { replace: true })
    } catch (e) {
      setBusy(false)
      toast.error(t.fmt.labelled(t.editor.recoverFailed, failureText(e)))
    }
  }

  return (
    <>
      <TopBar />
      <div className="mx-auto flex max-w-[560px] flex-col items-center gap-4 px-5 py-20 text-center">
        <p className="text-sm text-muted-foreground">{t.editor.notFound}</p>
        {draft && (
          <section className="w-full rounded-lg border p-4 text-left">
            <h2 className="text-sm font-medium">{t.editor.recoverTitle}</h2>
            <p className="mt-1 text-xs text-muted-foreground">{t.editor.recoverHelp}</p>
            {(draft.fields.title || preview) && (
              <div className="mt-3 rounded-md bg-muted p-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words">
                {draft.fields.title && <div className="mb-1 font-medium">{draft.fields.title}</div>}
                {preview}
              </div>
            )}
            <Button className="mt-3" size="sm" disabled={busy} onClick={() => void recover()}>
              {busy ? t.editor.recovering : t.editor.recover}
            </Button>
          </section>
        )}
        <Link to={urls.recent()} className="text-sm text-brand underline underline-offset-4">
          {t.editor.backToList}
        </Link>
      </div>
    </>
  )
}
