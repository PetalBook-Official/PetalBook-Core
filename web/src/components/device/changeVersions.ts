import { spaceApi } from '@/api/client'
import type { PageMeta } from '@/api/types'
import { bodyUnder, browserStorage, DRAFT_KEYS, readDraft, type StoredDraft } from '@/editor/draftStore'
import { othersOf } from '@/editor/saveController'
import type { UnsentText } from '@/editor/unsentOf'
import { changedItem, type ItemSide, type ItemVersions } from '@/lib/deviceCopies'
import { isHere } from '@/lib/deviceSides'

// Both versions of one thing that is on this device and not on the server, for who looks at what is different
// (ChangeView). Nothing is changed by it, and nothing agreed to.

export interface Change {
  // What the lists call it.
  name: string
  space: string
  // A change in a kept space, which the device is asked about.
  item?: { page?: string; path?: string; kind?: string }
  // A text of this window.
  text?: UnsentText
}
export interface Versions extends ItemVersions {
  // Only the server has its version, and it does not answer now.
  serverUnknown?: boolean
  // Text that is shown as it was typed: it has no form of a page.
  raw?: boolean
}

// What can be looked at. (A to-do, a template and something shared by another app have no page to compare.)
const TEXTS: readonly string[] = ['page', 'aside', 'shared', 'source', 'note']
export const changeOf = (x: UnsentText): Change | null =>
  x.item || TEXTS.includes(x.kind)
    ? { name: x.name, space: x.space, ...(x.item ? { item: x.item } : { text: x }) }
    : null

// The server is not waited for longer than this. (Tests shorten it.)
export const serverPatience = { ms: 10_000 }

/** Null where it is not there any more. */
export async function versionsOf({ space, item, text }: Change, signal: AbortSignal): Promise<Versions | null> {
  // (The device has no name for some of what is damaged, and cannot be asked for it.)
  if (item && !item.page && !item.path) return { kind: item.kind ?? 'unreadable' }
  if (item) return changedItem(space, item, signal)
  if (!text) return null
  if (text.kind === 'note') return { kind: 'new', device: { body: text.raw ?? '' } }
  if (text.kind === 'source') return { kind: 'draft', serverUnknown: true, raw: true, device: { body: text.raw ?? '' } }
  const raw = browserStorage()?.getItem(text.id)
  const draft = raw ? readDraft(text.id.slice(DRAFT_KEYS.length), raw) : null
  return draft && ofDraft(space, draft, text, signal)
}

async function ofDraft(space: string, d: StoredDraft, x: UnsentText, signal: AbortSignal): Promise<Versions> {
  const page = decodeURIComponent(x.ref.split('/')[2] ?? '')
  const asked = AbortSignal.any([signal, AbortSignal.timeout(serverPatience.ms)])
  let unknown = x.kind === 'shared'
  const seen = unknown
    ? undefined
    : await spaceApi(space)
        .getPage(page, asked, true)
        .catch((e: { status?: number }) => {
          signal.throwIfAborted()
          // It has no such page: all of it is new.
          unknown = e.status !== 404
          return undefined
        })
  // A device that answers in place of the server has its own changes in the page: the server's version is beside them.
  const own = isHere(space)
    ? await changedItem(space, { page }, asked).catch(() => {
        signal.throwIfAborted()
        unknown = true
        return null
      })
    : null
  if (own) unknown = false
  const here = seen?.draft ?? seen
  const server: ItemSide | undefined = own ? own.server : here && { path: seen?.path, meta: here.meta, body: here.body }
  const body =
    d.bodyText ??
    (d.bodyJson ? (await import('@/markdown')).docToMarkdown(d.bodyJson) : (bodyUnder(d, seen) ?? here?.body))
  const { title, subtitle, source, tags, others } = d.fields
  const meta: PageMeta = {
    ...(others ?? d.header ?? (here ? othersOf(here.meta) : {})),
    ...(title ? { title } : {}),
    ...(subtitle ? { subtitle } : {}),
    ...(source.length ? { source } : {}),
    ...(tags.length ? { tags } : {}),
  }
  return {
    kind: server || unknown ? 'changed' : 'new',
    path: seen?.path,
    ...(server && !unknown && { server }),
    ...(unknown && { serverUnknown: true }),
    device: { path: seen?.path, ...(body === undefined ? { why: 'missing' } : { meta, body }) },
  }
}
