// The one decision: what to do when what the server shows may not be what this
// controller believes. Every divergence funnels here: any 409 to a store, a
// delete or a commit, any `stale: true`, any state with a request that was sent
// and never answered. No other code decides whether something is "ours" or marks
// text saved after a divergence.
//
// Inputs
//   known.fileRev   the file rev the controller last adopted
//   known.ours      a digest of every full content (header and body, with the base
//                   rev) this controller has sent as a draft since it adopted that
//                   rev, answered or not, plus the draft it was opened on. Emptied
//                   when a new file rev is adopted and at every conflict resolution.
//                   (If its cap were ever reached the caller passes it empty: the
//                   answer is then a conflict dialog, never a silent adoption.)
//   known.draftVersion  the version of the draft the controller last had stored
//                   (an answered store, or the draft it was opened on), or null
//   known.mark      which edits the editor's text contains (editMark.ts)
//   known.textBase  the rev the editor's text is on, when that is not known.fileRev:
//                   the text lacks what the file has besides, and a store on that
//                   rev merges it (see SaveController.textBase)
//   server          what the server shows, as just observed (the body of a 409, or
//                   a GET): the file with its rev, and the caller's draft or null;
//                   and `committed`, when the server applied the caller's draft
//                   itself
//   editor          whether the editor's text equals that file / that draft
//
// Definitions
//   moved       server.file.rev != known.fileRev
//   swept       there is no draft, and the server's `committed` is the version
//               known.draftVersion: the server applied our own last draft (others
//               may have saved the file since, and also taken it back to the very
//               rev known.fileRev: a rev is the content and says nothing of what
//               happened in between)
//   vanished    there is no draft, and the one we had may have been applied: it is
//               gone and the server does not remember it (it has restarted), or
//               `committed` is a store of ours that was never answered
//   fileOurs    the server file's whole content is in known.ours
//   draftOurs   the server draft's whole content and base rev are in known.ours, or
//               it is the version known.draftVersion
//   behind      the server shows its draft merged with what others saved since, so
//               its content is nobody's, and that draft's edits are all in the
//               editor's text: the text comes after it
//   refused     the draft there is ours and stale, on known.textBase (storing on
//               that rev was tried, and cannot be merged) or on the file's own rev
//               (it may have been in the file and taken out since), and the person
//               has not chosen it over the file
//
// Rules, first match wins
//   #  draft     file          editor          decision
//   0  behind    any           any                                   -> behind: store on
//                                                                      the text's own rev
//   1  present   any           any             draft not ours        -> conflict-draft
//   1b none      swept         any                                   -> committed
//   1d vanished  any           differs                               -> conflict-file
//   1c ours      moved, not    undone (nothing typed is left)        -> behind
//                ours
//   2  any       moved, not    any                                   -> conflict-file
//                ours
//   2b refused   unmoved       any                                   -> conflict-file
//   3  none      unmoved, or   equals the file                       -> holds(file)
//                moved & ours
//   4  none      unmoved, or   differs                               -> proceed: store
//                moved & ours
//   5  ours      unmoved, or   equals the file                       -> proceed: delete the draft
//                moved & ours
//   6  ours      unmoved       equals the draft, draft not stale     -> holds(draft)
//   7  ours      unmoved, or   otherwise                             -> proceed: store
//                moved & ours
//
// "holds" is the only way to "saved" or "stored": the file or the draft, as just
// observed, is the editor's text. "proceed" with a moved file means: adopt that
// rev (our own older text was committed), forget `ours`, then do what it says
// with the editor's text. A conflict keeps the editor's text and hands the choice
// to the person. "committed" is a commit of our own text that no answer reached:
// the caller treats it as the answer to its own commit (the page with `textRev`,
// which differs from `rev` when the save rewrote links). Rule 2 does not look at anything else: a file that changed
// under us and is not our own text is a conflict whatever the draft or the
// editor say.

import type { PageMeta } from '@/api/types'
import { sha256Hex } from './digest'
import { contains, markOfVersion, type Mark } from './editMark'

export interface Body {
  meta: PageMeta
  body: string
}
// A draft this controller sent, as a digest of its header and body (256 bits) and
// the base rev it was sent on. Digests, not contents: every send since the file
// rev was adopted is kept, however many, at a few dozen bytes each.
export interface Ours {
  baseRev: string
  digest: string
  // Set on the file a commit of ours wrote with link rewrites: `digest` is that
  // file, at rev `onto`, and `baseRev` is the commit's `textRev`, the rev the text
  // typed during the commit is on (see SaveController.committed).
  onto?: string
  // That commit was a merge: the file has text the typed text does not.
  merged?: true
}
export interface ServerDraftView extends Body {
  version: string
  baseRev: string
  stale: boolean
  merged?: true
}
export interface ServerView {
  file: Body & { rev: string }
  draft: ServerDraftView | null
  committed?: { version: string; rev: string; textRev: string } | null
}
export interface Known {
  fileRev: string
  ours: Ours[]
  draftVersion?: string | null
  // The version of the draft last seen on the server, also when its text is not known; not when its delete was asked
  // for and never answered.
  heldVersion?: string | null
  // The mark of a store that was never answered.
  lost?: string
  // The person chose this text over the file as it is now.
  chosen?: boolean
  mark?: Mark
  textBase?: string
}
export interface EditorView {
  equalsFile: boolean
  equalsDraft: boolean
  // The text is the file as it was at known.fileRev, or was when the delete of its draft was asked for, and is on that
  // rev: nothing in the draft is wanted, and what was typed since can be stored there.
  undone?: boolean
}

export type Decision =
  | { kind: 'behind' }
  | { kind: 'conflict-draft'; afterFile: boolean }
  | { kind: 'conflict-file' }
  | { kind: 'committed'; textRev: string }
  | { kind: 'holds'; where: 'file' | 'draft'; adoptFile: boolean }
  | { kind: 'proceed'; then: 'store' | 'delete'; adoptFile: boolean }

const canonical = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(v) ?? 'null'
}

// Whether two header-and-body pairs say the same thing. Key order does not
// matter (the server decides it), and `id` and `created` that one side leaves
// out are the server's to keep, so they do not count.
export function sameContent(a: Body, b: Body): boolean {
  if (a.body !== b.body) return false
  const strip = (m: PageMeta, other: PageMeta) => {
    const out = { ...m }
    for (const k of ['id', 'created']) if (!(k in other)) delete out[k]
    return out
  }
  return canonical(strip(a.meta, b.meta)) === canonical(strip(b.meta, a.meta))
}

// `id` and `created` are the server's: they never tell two contents apart.
export const contentDigest = (b: Body): string => {
  const { id: _id, created: _created, ...meta } = b.meta
  void _id
  void _created
  return sha256Hex(`${canonical(meta)}\u0000${b.body}`)
}
export const oursOf = (baseRev: string, b: Body): Ours => ({ baseRev, digest: contentDigest(b) })

export function reconcile(known: Known, server: ServerView, editor: EditorView): Decision {
  const moved = server.file.rev !== known.fileRev
  const fileDigest = contentDigest(server.file)
  const fileOurs = known.ours.some((o) => o.digest === fileDigest)
  const d = server.draft
  const draftDigest = d ? contentDigest(d) : ''
  const sameText = d !== null && known.ours.some((o) => o.baseRev === d.baseRev && o.digest === draftDigest)

  if (d?.merged && !sameText && known.mark && contains(known.mark, markOfVersion(d.version))) return { kind: 'behind' }
  // By its version as well: a draft shown merged has another content and base than the same draft as it is stored.
  const draftOurs = sameText || (d !== null && d.version === known.draftVersion)
  // (A text that lacks what the file has is weighed against it whatever becomes of the other draft.)
  if (d && !draftOurs)
    return { kind: 'conflict-draft', afterFile: d.stale || (moved && !fileOurs) || known.textBase !== undefined }
  const c = server.committed
  // Whatever the file is now, also the very one the text was typed on: what is not in it has been taken out since.
  if (!d && c && known.draftVersion && c.version === known.draftVersion)
    return { kind: 'committed', textRev: c.textRev || c.rev }
  // Applied as well, or so it may be, but not known from which text to go on: stored on the file, what somebody took
  // out would be back.
  if (!d && !editor.equalsFile) {
    const asIs = c && fileOurs && c.rev === server.file.rev && (c.textRev || c.rev) === c.rev
    if (known.heldVersion && !(moved && fileOurs)) return { kind: 'conflict-file' }
    if (known.lost && c?.version.endsWith(`.${known.lost}`) && !asIs) return { kind: 'conflict-file' }
  }
  if (moved && !fileOurs && d && editor.undone) return { kind: 'behind' }
  if (moved && !fileOurs) return { kind: 'conflict-file' }
  if (!moved && d?.stale && d.baseRev === known.textBase) return { kind: 'conflict-file' }
  // On the file as it is and stale: it may have been in the file and taken out again (a crash while it was applied).
  if (!moved && d?.stale && d.baseRev === server.file.rev && !known.chosen && !editor.equalsFile)
    return { kind: 'conflict-file' }
  if (!d)
    return editor.equalsFile
      ? { kind: 'holds', where: 'file', adoptFile: moved }
      : { kind: 'proceed', then: 'store', adoptFile: moved }
  if (editor.equalsFile) return { kind: 'proceed', then: 'delete', adoptFile: moved }
  if (!moved && editor.equalsDraft && !d.stale) return { kind: 'holds', where: 'draft', adoptFile: false }
  return { kind: 'proceed', then: 'store', adoptFile: moved }
}
