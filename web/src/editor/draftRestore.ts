// Deciding what to do when a page is opened and there may be two drafts besides
// the file: the server's (`page.draft`) and this browser's (local).
//
// Nothing is decided by clocks on two machines. The first question is whether the
// server's text (its draft, or the file it made of one) is known to come after the
// local copy: both carry a mark of the edits they contain (editMark.ts). If so the
// copy has no say, whatever it holds: a browser writes its storage to disk seconds
// late, so after a crash the copy may be from before text the server has, and what
// the server's text lacks was deleted on purpose.
//
// Otherwise a local draft records the rev its
// text was typed on and digests of what had been sent from it; those go to
// `reconcile` (reconcile.ts, the one decision) together with what the server shows
// now. A file or draft that is exactly something this editor sent is its own text
// (the server committed it) and the local text goes up on top; anything else is
// shown to the person next to what the server has. A local draft that equals what
// the server holds is dropped. Whichever branch is taken, no text is dropped
// unless the server already holds it or the person chose against it.

import type { Page } from '@/api/types'
import type { DocJSON } from '@/markdown'
import { filedAs, type StoredDraft } from './draftStore'
import { contains, markOfVersion, mergeMarks, parseMark, type Mark } from './editMark'
import { contentDigest, oursOf, reconcile, type Ours } from './reconcile'
import {
  buildSave,
  draftAsPage,
  fieldsOf,
  type ConflictInfo,
  type Draft,
  type Fields,
  type TextBase,
} from './saveController'

// What the editor is loaded with. `doc` is a local draft's document;
// `markdown` is the server draft's body (or the basis of a local draft that
// never edited the body); with neither, the body is the file's, untouched.
export interface Content {
  fields: Fields
  doc?: DocJSON
  markdown?: string
  // `markdown` is a local draft's body as it was typed in the source view: it
  // is the body as it stands, not something the editor may rewrite.
  typed?: true
}

// What the controller starts out knowing (see reconcile.ts): the rev the text on
// screen is typed on, and the drafts that count as the person's own text.
export interface Seed {
  lineage: string
  ours: Ours[]
  // The text is on a commit's `textRev` while the file is at its rewritten `rev`
  // (see SaveController.textBase).
  textBase?: TextBase
  // Which edits the text on screen contains. In a conflict those of that side alone: the choice adds the other's.
  marks: Mark
}

export type RestorePlan =
  // The editor shows the file. `dropLocal`: a local draft that says nothing the
  // server does not already say is to be removed.
  | { kind: 'file'; dropLocal: boolean; seed: Seed }
  // The editor shows the server's draft, which is already stored: nothing to send.
  // `token` is the browser's copy of the same text, kept until the text is in the file.
  | { kind: 'server'; content: Content; dropLocal: boolean; token?: string; seed: Seed }
  // The editor shows text that exists only in this browser: it is stored next.
  | { kind: 'local'; content: Content; token: string; seed: Seed }
  // Two versions of the person's text, or the text and the file. The editor
  // shows `content` (mine); the dialog offers the other side. `unsaved` says
  // whether mine exists only in this browser; `token` is the local draft.
  | {
      kind: 'conflict'
      info: ConflictInfo
      content: Content
      unsaved: boolean
      token?: string
      dropLocal: boolean
      seed: Seed
    }

// The page could not be read: the editor shows the text kept here, and what becomes of it is planned once it has been
// (planReturn).
export interface UnreadPlan {
  kind: 'unread'
  content: Content
  // None where nothing is kept of it yet: a page as it was opened before.
  token?: string
  seed: Seed
}

// Whether a text goes up on the file it was typed on, though the page has another by now, and is merged there, as that of an
// editor that was open all along: it was typed on a page as the server gave it, and nothing of it was ever sent. So it is
// newer than that file, and nobody can have taken a part of it out.
const isMerged = (d: StoredDraft): boolean =>
  d.opened !== undefined &&
  (d.bodyText !== undefined || d.bodyJson !== undefined) &&
  !d.sent?.length &&
  d.held === undefined &&
  d.lost === undefined

export function planRestore(
  page: Page,
  local: StoredDraft | null,
  toMarkdown: (doc: DocJSON) => string,
  normalizeBody: (md: string) => string,
): RestorePlan {
  const server = page.draft
  const norm = (body: string) => () => normalizeBody(body)
  const serverContent = (): Content => ({ fields: fieldsOf(server!.meta, page.meta), markdown: server!.body })
  const serverAsDraft = (): Draft => ({ ...fieldsOf(server!.meta, page.meta), body: server!.body })
  // The draft the controller holds when the editor shows it.
  const held = (): Ours[] => (server ? [oursOf(server.baseRev, server)] : [])
  const serverShown = () => draftAsPage(page, server!)
  const serverDraft = () => ({
    version: server!.version,
    baseRev: server!.baseRev,
    meta: server!.meta,
    body: server!.body,
    updated: server!.updated,
  })

  const draftMark = markOfVersion(server?.version)
  const committedMark = markOfVersion(page.committed?.version)
  const localMark = parseMark(local?.mark)
  // What the server's side contains, and what the text does that goes on from both.
  const serverMarks = server ? draftMark : committedMark
  const bothMarks = mergeMarks(localMark, serverMarks)

  // A copy the server had confirmed as its draft decides nothing: that draft is
  // still there (the plan is the server's, and the copy stays with it), or it was
  // committed, or replaced or deleted by a request that named it, and then what
  // the server shows now succeeds it and the copy goes.
  if (local?.confirmed !== undefined) {
    const bare = planRestore(page, null, toMarkdown, normalizeBody)
    const plan = { ...bare, seed: { ...bare.seed, marks: mergeMarks(bare.seed.marks, localMark) } }
    const same = server?.version === local.confirmed
    if (plan.kind === 'local') return plan
    // Kept because the device does not have this very file yet (lib/ownTexts): it stays until then.
    if (plan.kind === 'file' && local.confirmed === filedAs(page.rev)) return { ...plan, dropLocal: false }
    return same && plan.kind !== 'file'
      ? { ...plan, token: local.token, dropLocal: false }
      : { ...plan, dropLocal: !same }
  }

  if (!local) {
    if (!server) return { kind: 'file', dropLocal: false, seed: { lineage: page.rev, ours: [], marks: serverMarks } }
    // A draft the file has moved on from: the draft is "mine", the file "theirs"
    // (unless the draft says what the file says: a leftover, nothing to choose).
    if (server.stale && buildSave(page, serverAsDraft(), norm(page.body)) === null)
      return { kind: 'file', dropLocal: false, seed: { lineage: page.rev, ours: held(), marks: serverMarks } }
    if (server.stale)
      return {
        kind: 'conflict',
        info: { kind: 'file', theirs: page, mine: serverAsDraft() },
        content: serverContent(),
        unsaved: false,
        dropLocal: false,
        seed: { lineage: server.baseRev, ours: held(), marks: serverMarks },
      }
    return {
      kind: 'server',
      content: serverContent(),
      dropLocal: false,
      seed: { lineage: server.baseRev, ours: held(), marks: serverMarks },
    }
  }

  // The server's text comes after the copy: as if there were no copy, which goes. (A copy that says the very same as
  // the draft is kept with it, below.)
  const outdated = (): RestorePlan => {
    const plan = planRestore(page, null, toMarkdown, normalizeBody)
    return plan.kind === 'local' ? plan : { ...plan, dropLocal: true }
  }
  if (!server && contains(committedMark, localMark)) return outdated()

  // The local text as a draft, its body filled in from what it was typed on.
  const typed: Draft = {
    ...local.fields,
    body: local.bodyText ?? (local.bodyJson ? toMarkdown(local.bodyJson) : undefined),
    ...(local.bodyText !== undefined ? { bodyTyped: true } : {}),
  }
  const localContent = (basisBody: string): Content => ({
    fields: local.fields,
    ...(local.bodyText !== undefined
      ? { markdown: local.bodyText, typed: true as const }
      : local.bodyJson
        ? { doc: local.bodyJson }
        : { markdown: basisBody }),
  })
  // The text on the rev it was typed on, while the file is at another: with the header that one had, as the copy kept it.
  const typedOn = (): TextBase => {
    const { id, title, subtitle, source, tags } = page.meta
    const named = Object.entries({ id, title, subtitle, source, tags }).filter(([, v]) => v !== undefined)
    return {
      rev: page.rev,
      base: local.baseRev,
      meta: local.header ? { ...Object.fromEntries(named), ...local.header } : page.meta,
    }
  }
  // What the page was when the text was typed, and what had been sent from it.
  const known = { fileRev: local.baseRev, ours: local.sent ?? [], mark: localMark }

  if (!server) {
    // Typed during a commit of ours that the server wrote with link rewrites, and the
    // file is still that one: the text is on the commit's textRev, and is stored on
    // it (the server makes the rewrites again). Or one it merged with what others wrote, the same way; but a text
    // without a body of its own would be shown with theirs, which is not what was typed on: that is asked about.
    const pageDigest = contentDigest(page)
    if (
      known.ours.some(
        (o) =>
          o.onto === page.rev &&
          o.baseRev === local.baseRev &&
          o.digest === pageDigest &&
          !(o.merged && typed.body === undefined),
      )
    )
      return {
        kind: 'local',
        content: localContent(page.body),
        token: local.token,
        seed: {
          lineage: local.baseRev,
          ours: known.ours,
          textBase: typedOn(),
          marks: bothMarks,
        },
      }
    const mine: Draft = { ...typed, body: typed.body ?? page.body }
    // Same as the file (a commit landed after the draft was taken, or the edit
    // was undone): the file, as just observed, is the text. Nothing to restore.
    const equalsFile = buildSave(page, mine, norm(page.body)) === null
    if (equalsFile) return { kind: 'file', dropLocal: true, seed: { lineage: page.rev, ours: [], marks: bothMarks } }
    const d = reconcile(known, { file: page, draft: null }, { equalsFile, equalsDraft: false })
    // Typed on a file that has since changed and is not our own text: both sides.
    if (d.kind === 'conflict-file' && isMerged(local))
      // (What cannot be merged is asked about once the server has said so.)
      return {
        kind: 'local',
        content: localContent(page.body),
        token: local.token,
        seed: { lineage: local.baseRev, ours: [], textBase: typedOn(), marks: localMark },
      }
    if (d.kind === 'conflict-file') {
      // A text that was stored on the server as a draft (it has sent digests) whose draft
      // is gone, with the page moved on, is an older copy: say so, and when it was written.
      // Of any other nothing says which is newer, nor of one that comes after the draft the file was made of.
      const older =
        local.sent && local.sent.length > 0 && !contains(localMark, committedMark)
          ? { older: { savedAt: local.savedAt } }
          : { unsure: true as const }
      return {
        kind: 'conflict',
        info: { kind: 'file', theirs: page, mine, ...older, writtenAt: local.savedAt },
        content: localContent(page.body),
        unsaved: true,
        token: local.token,
        dropLocal: false,
        seed: { lineage: local.baseRev, ours: [], marks: localMark },
      }
    }
    // Our own text was committed and the file moved to it: build on that file, as adopting it does.
    const adopted = d.kind === 'proceed' && d.adoptFile
    return {
      kind: 'local',
      content: localContent(page.body),
      token: local.token,
      seed: adopted
        ? { lineage: page.rev, ours: [], marks: bothMarks }
        : { lineage: local.baseRev, ours: known.ours, marks: bothMarks },
    }
  }

  const mine: Draft = { ...typed, body: typed.body ?? server.body }
  const equalsDraft = buildSave(serverShown(), mine, norm(server.body)) === null
  // The server has all of it, and the draft can be committed as it is. The copy
  // stays with it (the controller marks it confirmed at its next store).
  if (equalsDraft && !server.stale)
    return {
      kind: 'server',
      content: serverContent(),
      dropLocal: false,
      token: local.token,
      seed: { lineage: server.baseRev, ours: held(), marks: bothMarks },
    }
  if (contains(draftMark, localMark)) return outdated()
  // A stale draft that says what the file says is a leftover, nothing to choose.
  if (equalsDraft && buildSave(page, serverAsDraft(), norm(page.body)) === null)
    return { kind: 'file', dropLocal: true, seed: { lineage: page.rev, ours: held(), marks: bothMarks } }
  const equalsFile = buildSave(page, mine, norm(page.body)) === null
  const d = reconcile(
    typed.body === undefined ? { ...known, mark: undefined } : known,
    { file: page, draft: server },
    { equalsFile, equalsDraft },
  )
  // Typed after the draft that the server shows merged with what others saved since: it goes up on its own base.
  if (d.kind === 'behind')
    return {
      kind: 'local',
      content: localContent(server.body),
      token: local.token,
      seed: {
        lineage: local.baseRev,
        ours: known.ours,
        textBase: typedOn(),
        marks: bothMarks,
      },
    }
  if (d.kind === 'conflict-draft') {
    // Another draft than the one this text was typed on: the person's two texts.
    // When the server's is also stale, the file is weighed against the winner afterwards.
    return {
      kind: 'conflict',
      info: {
        kind: 'draft',
        theirs: serverShown(),
        mine,
        draft: serverDraft(),
        fileMeta: page.meta,
        writtenAt: local.savedAt,
        ...(d.afterFile ? { after: page } : {}),
      },
      content: localContent(server.body),
      unsaved: true,
      token: local.token,
      dropLocal: false,
      seed: { lineage: local.baseRev, ours: [], marks: localMark },
    }
  }
  if (d.kind === 'conflict-file')
    return {
      kind: 'conflict',
      info: { kind: 'file', theirs: page, mine, writtenAt: local.savedAt },
      content: localContent(server.body),
      unsaved: true,
      token: local.token,
      dropLocal: false,
      seed: { lineage: local.baseRev, ours: [], marks: bothMarks },
    }
  // Typed on top of the server draft that is there: newer, so it goes up.
  const adopted = d.kind === 'proceed' && d.adoptFile
  return {
    kind: 'local',
    content: localContent(server.body),
    token: local.token,
    seed: adopted
      ? { lineage: page.rev, ours: [], marks: bothMarks }
      : { lineage: local.baseRev, ours: known.ours, marks: bothMarks },
  }
}

// Whether what the server had of this text is gone and is not what the file says: a draft discarded on another device, or
// made a version that somebody took back since. An open editor asks then (reconcile.ts); stored on the file as it is, what
// was taken out would be back with nobody looking.
export const takenOut = (page: Page, draft: StoredDraft): boolean =>
  !page.draft &&
  !isMerged(draft) &&
  reconcile(
    {
      fileRev: draft.baseRev,
      ours: draft.sent ?? [],
      heldVersion: draft.held,
      lost: draft.lost,
      mark: parseMark(draft.mark),
    },
    { file: page, draft: null, committed: page.committed },
    { equalsFile: false, equalsDraft: false },
  ).kind !== 'proceed'

// A page that was opened without an answer of the server's, on the text kept here, once it has been read: as when it is
// opened, with the text as it is by then. And as an editor asks that was open all along, where an earlier part of the
// text has been taken out meanwhile. `gone`: the text was let go in another window.
export function planReturn(
  page: Page,
  local: StoredDraft,
  gone: boolean,
  toMarkdown: (doc: DocJSON) => string,
  normalizeBody: (md: string) => string,
): RestorePlan {
  if (gone) return planGone(page, local, toMarkdown, normalizeBody)
  const plan = planRestore(page, local, toMarkdown, normalizeBody)
  if (plan.kind !== 'local' || !takenOut(page, local)) return plan
  const { fields, doc, markdown, typed } = plan.content
  const mine: Draft = {
    ...fields,
    body: doc ? toMarkdown(doc) : markdown,
    ...(typed ? { bodyTyped: true } : {}),
  }
  return {
    kind: 'conflict',
    info: { kind: 'file', theirs: page, mine, writtenAt: local.savedAt },
    content: plan.content,
    unsaved: true,
    token: local.token,
    dropLocal: false,
    seed: { lineage: local.baseRev, ours: [], marks: parseMark(local.mark) },
  }
}

// A text that is only on the screen: unless the server has it or a later one, the person is asked, whatever it was typed
// on. It is taken as one of which nothing is known (no file has the rev ''), and is stored that way while the question is
// open, so that it is asked again and not sent when it is left without an answer.
function planGone(
  page: Page,
  local: StoredDraft,
  toMarkdown: (doc: DocJSON) => string,
  normalizeBody: (md: string) => string,
): RestorePlan {
  const { held: _held, lost: _lost, ...text } = local
  void [_held, _lost]
  // (Beside a draft that is there it is the draft that is asked about.)
  const unknown: StoredDraft = { ...text, baseRev: page.draft ? local.baseRev : '', sent: [] }
  let plan = planRestore(page, unknown, toMarkdown, normalizeBody)
  if (plan.kind === 'local') plan = planRestore(page, { ...unknown, mark: undefined }, toMarkdown, normalizeBody)
  if (plan.kind === 'conflict' && plan.info.kind === 'file') plan.info.gone = true
  return plan
}
