// Who made which change, when a comparison spans several versions by several people.
//
// A comparison of version A with a later version B says what changed, not who changed it. Here the versions in
// between are compared one after another (A with the first, the first with the second, and so on), and every
// character of the document is followed through them. The result says, for each inserted character of B, which step
// inserted it, and for each deleted character of A, which step deleted it; a span changed several times keeps its
// last step. `tintDiff` then writes that onto the ordinary A to B comparison, which stays what it is: the same
// document, the same marks, plus who and when on each inserted or deleted span.
//
// "Character" here is a unit of the document read in order: one UTF-16 code unit of text, or one atom (an image, a
// line break, a formula, a rule). The merged document of a comparison (doc.ts) projects exactly to both of its sides,
// so its units line up with the units of the two documents it was made from; when they do not (they must; the tests
// make sure of it) the attribution is dropped and the comparison is shown as it always was.

import { diffDocs } from './index'
import { DEL, INS, type Node } from './doc'
import { graphemeCount } from './segment'

type Mark = NonNullable<Node['marks']>[number]
type Kind = 'keep' | 'ins' | 'del'

// Nodes that count as one unit and are not entered.
const ATOMS = new Set([
  'image',
  'hardBreak',
  'rawInline',
  'footnoteRef',
  'mathInline',
  'mathBlock',
  'horizontalRule',
  'rawBlock',
])

function kindOf(n: Node, inherited: Kind): Kind {
  const d = n.attrs?.diff
  if (d === 'ins' || d === 'del') return d
  if (n.type === 'text' || ATOMS.has(n.type ?? '')) {
    for (const m of n.marks ?? []) {
      if (m.type === INS) return 'ins'
      if (m.type === DEL) return 'del'
    }
  }
  return inherited
}

// The runs of units of a document, in order, each said to be kept, inserted or deleted. A plain document has only
// kept runs.
function runsOf(doc: Node, emit: (kind: Kind, n: number) => void): void {
  const walk = (n: Node, inherited: Kind) => {
    if (n.type === 'text') {
      const len = (n.text ?? '').length
      if (len > 0) emit(kindOf(n, inherited), len)
    } else if (ATOMS.has(n.type ?? '')) emit(kindOf(n, inherited), 1)
    else {
      const k = kindOf(n, inherited)
      for (const c of n.content ?? []) walk(c, k)
    }
  }
  for (const b of doc.content ?? []) walk(b, 'keep')
}

function countUnits(n: Node): number {
  let total = 0
  runsOf({ type: 'doc', content: [n] }, (_k, c) => (total += c))
  return total
}

// What is known about one version in the range: its number (1 for the first after A) is its place in `steps`.
export interface StepInfo {
  // The editor, by index in `editors`.
  editor: number
  // The commit's time, RFC 3339.
  at: string
}

export interface Attribution {
  // By unit of B: the step that inserted it (1 and up), or 0 when the steps do not say.
  inserted: Uint8Array
  // By unit of A: the step that deleted it, or 0.
  deleted: Uint8Array
  // Steps, in order; `steps[0]` is the first version after A.
  steps: StepInfo[]
}

// Follows the units of A through the versions that come after it.
export class Chain {
  private cur: Node
  // By unit of the current document: where it came from in A, or -1 when a step inserted it.
  private origin: Int32Array
  // By unit of the current document: the step that inserted it (0: it is A's own).
  private by: Uint8Array
  private readonly deleted: Uint8Array
  private readonly first: Node
  private count = 0
  private broken = false

  constructor(a: Node) {
    this.first = a
    this.cur = a
    const n = countUnits(a)
    this.origin = Int32Array.from({ length: n }, (_v, i) => i)
    this.by = new Uint8Array(n)
    this.deleted = new Uint8Array(n)
  }

  get steps(): number {
    return this.count
  }
  get ok(): boolean {
    return !this.broken
  }
  get base(): Node {
    return this.first
  }

  // The next version, as a document.
  push(next: Node): void {
    if (this.broken) return
    if (this.count >= 250) {
      this.broken = true
      return
    }
    const step = ++this.count
    const merged = diffDocs(this.cur, next).doc
    const total = countUnits(next)
    const origin = new Int32Array(total)
    const by = new Uint8Array(total)
    let oldAt = 0
    let newAt = 0
    let bad = false
    runsOf(merged, (kind, n) => {
      if (bad) return
      if (kind === 'ins') {
        if (newAt + n > total) return void (bad = true)
        origin.fill(-1, newAt, newAt + n)
        by.fill(step, newAt, newAt + n)
        newAt += n
      } else if (kind === 'del') {
        if (oldAt + n > this.origin.length) return void (bad = true)
        for (let i = 0; i < n; i++) {
          const from = this.origin[oldAt + i]
          if (from >= 0) this.deleted[from] = step
        }
        oldAt += n
      } else {
        if (oldAt + n > this.origin.length || newAt + n > total) return void (bad = true)
        origin.set(this.origin.subarray(oldAt, oldAt + n), newAt)
        by.set(this.by.subarray(oldAt, oldAt + n), newAt)
        oldAt += n
        newAt += n
      }
    })
    if (bad || oldAt !== this.origin.length || newAt !== total) {
      this.broken = true
      return
    }
    this.cur = next
    this.origin = origin
    this.by = by
  }

  // The attribution, once every version has been pushed; null when the units did not line up.
  finish(steps: StepInfo[]): Attribution | null {
    if (this.broken || steps.length !== this.count) return null
    return { inserted: this.by, deleted: this.deleted, steps }
  }
}

// --- writing it onto a comparison ------------------------------------------------------------------------------

// What a tinted span says about who made it.
export interface Who {
  // The index in the list of editors, and the colour (0 to 11) it is drawn in.
  editor: number
  colour: number
  name: string
  at: string
}

export interface EditorTally {
  inserted: number
  deleted: number
}

export interface Tinted {
  doc: Node
  // By editor: characters (graphemes) added and removed.
  tally: EditorTally[]
}

export const BLOCK_WHO = 'diffBy'

interface Ctx {
  kind: Kind
  // For a block inserted or deleted as a whole: the step it is drawn for.
  block: { kind: 'ins' | 'del'; step: number } | null
}

// The same comparison with each inserted or deleted span marked with its editor. `editors` and `colours` are indexed
// by editor. Units no step claims are given to the last step: the person who made the version compared with. Null
// when the units of the comparison do not line up with the attribution.
export function tintDiff(merged: Node, att: Attribution, editors: { name: string; colour: number }[]): Tinted | null {
  const last = att.steps.length
  if (last === 0) return null
  let oldTotal = 0
  let newTotal = 0
  runsOf(merged, (k, n) => {
    if (k !== 'ins') oldTotal += n
    if (k !== 'del') newTotal += n
  })
  if (oldTotal !== att.deleted.length || newTotal !== att.inserted.length) return null

  const tally: EditorTally[] = editors.map(() => ({ inserted: 0, deleted: 0 }))
  let oldAt = 0
  let newAt = 0
  const whoOf = (step: number): Who => {
    const s = att.steps[step - 1]
    return { editor: s.editor, colour: editors[s.editor].colour, name: editors[s.editor].name, at: s.at }
  }
  // The step of the unit at `i` of the side the kind reads, or the last one.
  const stepAt = (kind: 'ins' | 'del', i: number) => (kind === 'ins' ? att.inserted[i] : att.deleted[i]) || last

  // Splits `len` units starting at `from` into runs of one step.
  const runs = (kind: 'ins' | 'del', from: number, len: number) => {
    const out: { at: number; len: number; step: number }[] = []
    for (let i = 0; i < len; i++) {
      const s = stepAt(kind, from + i)
      const prev = out[out.length - 1]
      if (prev && prev.step === s) prev.len++
      else out.push({ at: i, len: 1, step: s })
    }
    return out
  }

  const withWho = (m: Mark | undefined, type: string, who: Who): Mark => ({
    type,
    attrs: { ...(m?.attrs ?? {}), editor: who.editor, colour: who.colour, who: who.name, at: who.at },
  })

  const walk = (n: Node, ctx: Ctx): Node[] => {
    if (n.type === 'text') {
      const text = n.text ?? ''
      if (text.length === 0) return [n]
      const kind = kindOf(n, ctx.kind)
      if (kind === 'keep') {
        oldAt += text.length
        newAt += text.length
        return [n]
      }
      const from = kind === 'ins' ? newAt : oldAt
      if (kind === 'ins') newAt += text.length
      else oldAt += text.length
      const own = (n.marks ?? []).find((m) => m.type === (kind === 'ins' ? INS : DEL))
      const out: Node[] = []
      for (const r of runs(kind, from, text.length)) {
        const who = whoOf(r.step)
        const piece = text.slice(r.at, r.at + r.len)
        const t = tally[who.editor]
        if (kind === 'ins') t.inserted += graphemeCount(piece)
        else t.deleted += graphemeCount(piece)
        // Inside a block marked as a whole the text is only marked where it is another step's.
        if (!own && ctx.block && ctx.block.step === r.step) {
          out.push({ ...n, text: piece })
          continue
        }
        const marks = (n.marks ?? []).filter((m) => m !== own)
        marks.push(withWho(own, kind === 'ins' ? INS : DEL, who))
        out.push({ ...n, text: piece, marks })
      }
      return out
    }
    if (ATOMS.has(n.type ?? '')) {
      const kind = kindOf(n, ctx.kind)
      if (kind === 'keep') {
        oldAt++
        newAt++
        return [n]
      }
      const at = kind === 'ins' ? newAt++ : oldAt++
      const who = whoOf(stepAt(kind, at))
      if (kind === 'ins') tally[who.editor].inserted++
      else tally[who.editor].deleted++
      if (n.attrs?.diff === 'ins' || n.attrs?.diff === 'del')
        return [{ ...n, attrs: { ...n.attrs, [BLOCK_WHO]: JSON.stringify(who) } }]
      const own = (n.marks ?? []).find((m) => m.type === (kind === 'ins' ? INS : DEL))
      const marks = (n.marks ?? []).filter((m) => m !== own)
      marks.push(withWho(own, kind === 'ins' ? INS : DEL, who))
      return [{ ...n, marks }]
    }
    const kind = kindOf(n, ctx.kind)
    let inner = ctx
    let attrs = n.attrs
    const d = n.attrs?.diff
    if (d === 'ins' || d === 'del') {
      // A whole block: drawn for the step of its first unit, and inside it only what other steps wrote is marked.
      const size = countUnits(n)
      const from = d === 'ins' ? newAt : oldAt
      let step = 0
      for (let i = 0; i < size && !step; i++) step = (d === 'ins' ? att.inserted[from + i] : att.deleted[from + i]) || 0
      step ||= last
      attrs = { ...n.attrs, [BLOCK_WHO]: JSON.stringify(whoOf(step)) }
      inner = { kind: d, block: { kind: d, step } }
    } else inner = { kind, block: ctx.block }
    const content = n.content?.flatMap((c) => walk(c, inner))
    return [{ ...n, ...(attrs ? { attrs } : {}), ...(content ? { content } : {}) }]
  }

  const content = (merged.content ?? []).flatMap((b) => walk(b, { kind: 'keep', block: null }))
  if (oldAt !== oldTotal || newAt !== newTotal) return null
  return { doc: { ...merged, content }, tally }
}
