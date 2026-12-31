// The person's own unsaved text of a shared page that is gone (docs/api.md, "A shared page that is gone"). They have no
// place in its space, so it is kept as a page of their own space's inbox, and the draft is then given up.

import { useState } from 'react'
import { useNavigate } from 'react-router'
import { FileX } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, spaceApi } from '@/api/client'
import { personalSpaceOf } from '@/api/toAccount'
import type { SharedGoneDraft } from '@/api/types'
import { KeptText } from '@/components/editor/KeptText'
import { PanelSkeleton } from '@/components/skeletons'
import { clearHeld, draftRefFor, draftsToOpen, sharedDraftId } from '@/editor/draftStore'
import { HOME_TENANT } from '@/lib/currentTenant'
import { failureText } from '@/lib/failure'
import { canWrite } from '@/lib/permissions'
import { docToMarkdown, markdownToDoc, type DocJSON } from '@/markdown'
import { t } from '@/i18n'
import { tps } from '@/i18n/pageSharing'
import { ShareNotice } from './Notice'

type Node = {
  type: string
  text?: string
  attrs?: Record<string, unknown>
  marks?: { type: string; attrs?: Record<string, unknown> }[]
  content?: Node[]
}

// What leads into the space or to the page's files leads nowhere now: a link leaves its words, a picture says so.
function withoutSpace(node: Node): Node[] {
  const { marks, ...rest } = node
  const kept = marks?.filter((m) => !(m.type === 'link' && /^(hidden:|\/(assets|_)\/)/.test(String(m.attrs?.href))))
  const marked = kept?.length ? { marks: kept } : {}
  if (node.type === 'image' && !/^(data:|blob:|https?:)/i.test(String(node.attrs?.src)))
    return [{ type: 'text', text: tps.reader.lostPicture(String(node.attrs?.alt ?? '')), ...marked }]
  return [{ ...rest, ...marked, ...(node.content ? { content: node.content.flatMap(withoutSpace) } : {}) }]
}
export const keptMarkdown = (markdown: string): string =>
  docToMarkdown(withoutSpace(markdownToDoc(markdown) as Node)[0] as DocJSON)

export default function GoneDraft({
  space,
  page,
  userId,
  server,
}: {
  space: string
  page: string
  userId: string
  server: SharedGoneDraft
}) {
  const navigate = useNavigate()
  const [ref] = useState(() => draftRefFor(userId, space, sharedDraftId(page)))
  const [local] = useState(() => draftsToOpen(ref).local)
  // What this device never sent is newer than what the server has.
  const [{ title, body, unsent }] = useState(() => {
    const unsent = local && local.confirmed === undefined ? local : null
    const written = unsent
      ? (unsent.bodyText ?? (unsent.bodyJson ? docToMarkdown(unsent.bodyJson) : (unsent.under ?? '')))
      : server.body
    return { title: unsent ? unsent.fields.title : server.title, body: keptMarkdown(written), unsent }
  })
  const own = useQuery({
    queryKey: ['shared', 'own-space', userId],
    queryFn: ({ signal }) => personalSpaceOf(userId, signal),
  })
  const [busy, setBusy] = useState(false)
  const to = own.data && canWrite(own.data) ? own.data : undefined

  const keep = async () => {
    if (!to) return
    setBusy(true)
    try {
      const made = await spaceApi(to.id, HOME_TENANT).createPage({
        folder: to.inbox,
        meta: title ? { title } : {},
        body,
      })
      if (!unsent || unsent.held === server.version)
        await api.deleteSharedDraft(space, page, server.version).catch(() => {})
      if (local) clearHeld(ref, local.token)
      toast.success(t.editor.recovered)
      void navigate(`/s/${to.id}/p/${made.id}`, { replace: true })
    } catch (e) {
      setBusy(false)
      toast.error(t.fmt.labeled(t.editor.recoverFailed, failureText(e)))
    }
  }

  // Not drawn before it is known where the text can go.
  if (own.isPending) return <PanelSkeleton />
  return (
    <ShareNotice icon={FileX} title={tps.reader.goneTitle} text={tps.reader.goneText}>
      <KeptText
        heading={t.editor.keptTitle}
        title={title || tps.reader.untitled}
        text={() => body}
        action={tps.reader.saveToInbox}
        onRecover={to ? () => void keep() : undefined}
        busy={busy}
      />
    </ShareNotice>
  )
}
