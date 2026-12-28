// Two people write in one page at the same time: the real SaveController, restore plan, kept drafts and header saves
// against a small server that merges on save (docs/api.md, "Merging on save"), over many random sequences. The model
// tests beside this one (modelHarness.ts) have pages of one paragraph, where nothing can be merged.
//
// A paragraph is `<key>:<text>` and a page the sorted list of them, so what a merge has to give is plain. Every change
// anyone makes writes a text of its own and is recorded with the text it was made from. Then, whatever happened:
//   - each paragraph ends as a text that nobody has changed since: nothing is lost, nothing old or deleted returns;
//   - there is only one such text: of two made from the same one, somebody was asked;
//   - people who keep to paragraphs of their own are not asked at all.
// With crashes the server also stops between writing a draft to the file and removing it, and forgets what it had
// applied. Then more is asked, but nothing is lost and nothing returns.
// A failure prints its seed and steps: MERGE_SEED=<seed> replays it alone. MERGE_FROM and MERGE_RUNS say which seeds.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/client'
import type { DraftInput, Page, PageDraft, PageMeta } from '@/api/types'
import { onPageSaved } from '@/lib/pageEvents'
import type { DocJSON } from '@/markdown'
import { planRestore, planReturn, takenOut } from './draftRestore'
import {
  bodyUnder,
  confirmDraft,
  copyNow,
  draftRefFor,
  draftsToOpen,
  draftStoreFor,
  loadDraft,
  type KeyValueStorage,
  type StoredDraft,
} from './draftStore'
import { parseMark } from './editMark'
import { saveHeaderKeys } from './headerSave'
import { openedCopy } from './openedCopy'
import { buildSave, fieldsOf, othersOf, SaveController, type Fields } from './saveController'

declare const process: { env: Record<string, string | undefined> }
const ID = '01JD3K8Q7Z'
const parse = (body: string) =>
  new Map(
    body
      .trim()
      .split('\n\n')
      .filter(Boolean)
      .map((p) => [p.slice(0, p.indexOf(':')), p]),
  )
const write = (m: Map<string, string>) =>
  [...m.keys()]
    .sort()
    .map((k) => m.get(k))
    .join('\n\n') + '\n'

interface Text {
  meta: PageMeta
  body: string
}
// The three-way merge, or null where a person has to look.
function merge<V>(base: Map<string, V>, ours: Map<string, V>, theirs: Map<string, V>): Map<string, V> | null {
  const out = new Map<string, V>()
  for (const k of new Set([...base.keys(), ...ours.keys(), ...theirs.keys()])) {
    const [b, o, t] = [base.get(k), ours.get(k), theirs.get(k)]
    const v = o === t || t === b ? o : o === b ? t : null
    if (v === null) return null
    if (v !== undefined) out.set(k, v)
  }
  return out
}
const mergeText = (b: Text, o: Text, t: Text): Text | null => {
  const m = (x: Text) => new Map(Object.entries(x.meta))
  const meta = merge(m(b), m(o), m(t))
  const body = merge(parse(b.body), parse(o.body), parse(t.body))
  return meta && body ? { meta: Object.fromEntries(meta), body: write(body) } : null
}

class Server {
  texts: Text[] = []
  file!: Text
  // `applying`: written to the file, perhaps, by a process that ended before it removed the draft.
  draft: (Text & { version: string; baseRev: string; applying?: boolean }) | null = null
  done: { version: string; rev: string; textRev: string; merged?: true } | undefined
  n = 0
  constructor(t: Text) {
    this.file = t
    this.rev(t)
  }
  rev(t: Text): string {
    const key = (x: Text) => JSON.stringify([Object.entries(x.meta).sort(), x.body])
    let i = this.texts.findIndex((x) => key(x) === key(t))
    if (i < 0) i = this.texts.push(t) - 1
    return `rev${i}`
  }
  at = () => this.rev(this.file)
  merged(base: string, t: Text): Text | null {
    return base === this.at() ? t : mergeText(this.texts[+base.slice(3)], t, this.file)
  }
  page = (): Page => ({ id: ID, path: 'a.md', folder: '', rev: this.at(), updated: 'u', ...this.file })
  stored = (): PageDraft | null => {
    if (!this.draft) return null
    const { applying, ...d } = this.draft
    return { ...d, updated: 'u', stale: !!applying || d.baseRev !== this.at() }
  }
  committed = () => (!this.draft && this.done ? { committed: this.done } : {})
  conflict = () =>
    new ApiError(409, 'conflict', '', { ...this.page(), ...this.committed() }, undefined, this.stored() as never)
  get(): Page {
    const d = this.stored()
    const m = d?.stale && !this.draft!.applying ? this.merged(d.baseRev, d) : null
    return {
      ...this.page(),
      ...this.committed(),
      ...(d
        ? {
            draft: m
              ? { ...d, ...m, baseRev: this.at(), stale: false, merged: true as const, textRev: this.rev(m) }
              : d,
          }
        : {}),
    }
  }
  put(i: DraftInput) {
    const chosen = i.chosen && i.baseRev === this.at()
    if ((this.draft?.version ?? '') === i.prev && this.draft?.applying && !chosen) this.settle()
    if ((this.draft?.version ?? '') !== i.prev) throw this.conflict()
    const applying = !!this.draft?.applying && !chosen
    this.draft = { version: `v${++this.n}.${i.mark}`, baseRev: i.baseRev, meta: i.meta, body: i.body, applying }
    this.done = undefined
    const stale = applying || this.merged(i.baseRev, i) === null
    return { version: this.draft.version, baseRev: i.baseRev, updated: 'u', stale }
  }
  remove(version: string, rev: string) {
    if (this.draft?.version !== version || rev !== this.at()) throw this.conflict()
    this.draft = null
  }
  commit(version: string): Page {
    const d = this.draft
    if (!d || d.version !== version) throw this.conflict()
    const m = this.merged(d.baseRev, d)
    if (d.applying && (!m || this.rev(m) !== this.at())) throw this.conflict()
    if (!m) throw this.conflict()
    this.file = m
    this.draft = null
    const textRev = this.rev({ meta: d.meta, body: d.body })
    const merged = textRev !== this.at() ? { merged: true as const } : {}
    this.done = { version, rev: this.at(), textRev, ...merged }
    return { ...this.page(), textRev, ...merged }
  }
  sweep() {
    if (this.draft?.applying) this.settle()
    else if (this.draft && this.merged(this.draft.baseRev, this.draft)) this.commit(this.draft.version)
  }
  // A draft that may be in the file goes when the file has all it says.
  settle() {
    const { version, baseRev } = this.draft!
    const m = this.merged(baseRev, this.draft!)
    if (m && this.rev(m) === this.at()) this.commit(version)
  }
  // The process ends while the draft is applied, before it is removed, and another one starts.
  crash() {
    const d = this.draft
    this.sweep()
    if (d && !this.draft) this.draft = { ...d, applying: true }
    this.done = undefined
  }
  save(base: string, t: Text): Page {
    const m = this.merged(base, t)
    if (!m) throw this.conflict()
    this.file = m
    return this.page()
  }
}

class Memory implements KeyValueStorage {
  data = new Map<string, string>()
  get length() {
    return this.data.size
  }
  key = (i: number) => [...this.data.keys()][i] ?? null
  getItem = (k: string) => this.data.get(k) ?? null
  // There is room for what is written, and none for the body it was written over.
  full = false
  setItem = (k: string, v: string) => {
    if (this.full && (JSON.parse(v) as { under?: string }).under !== undefined)
      throw new DOMException('full', 'QuotaExceededError')
    this.data.set(k, v)
  }
  removeItem = (k: string) => void this.data.delete(k)
}
const doc = (text: string): DocJSON => ({ type: 'doc', content: [{ type: 'text', text }] })
const toMd = (d: DocJSON) => d.content![0].text!

function random(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Answers how the sequence ended: with the texts as they have to be, or with a question.
async function run(
  seed: number,
  apart: boolean,
  crashes = false,
  away = false,
  devices = 1,
): Promise<'done' | 'asked'> {
  const rnd = random(seed)
  // (Drawn apart, so that a seed without crashes is the same sequence.)
  const bad = random(seed ^ 0x5bd1e995)
  const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]
  const log: string[] = []
  const fail = (what: string): never => {
    throw new Error(
      `${what}\n  seed ${seed}${apart ? ' (apart)' : ''}${crashes ? ' (crashes)' : ''}${away ? ` (away, devices: ${devices})` : ''}\n    ${log.join('\n    ')}`,
    )
  }
  const start = new Map(['a1', 'a2', 'b1', 'b2', 'c1'].map((k) => [k, `${k}:0`]))
  const s = new Server({ meta: { id: ID, title: 'title:0', status: 'status:0' }, body: write(start) })

  // What was made from what. A deletion is a text too; the same one for everybody.
  const from = new Map<string, Set<string>>()
  const made = new Map<string, Set<string>>([...start].map(([k, v]) => [k, new Set([v])]))
  for (const k of ['title', 'status']) made.set(k, new Set([`${k}:0`]))
  const before = new Map<string, string>()
  let n = 0
  const change = (who: string, key: string, now: string | undefined, gone = false) => {
    const next = `${key}:${gone ? 'gone' : who}${++n}`
    const was = now ?? [...(made.get(key) ?? [])].filter((v) => v.includes(':gone')).at(-1) ?? `${key}:none`
    before.set(next, was)
    from.set(was, (from.get(was) ?? new Set()).add(next))
    made.set(key, (made.get(key) ?? new Set()).add(next))
    log.push(`${who}: ${was} -> ${next}`)
    return next
  }

  const storage = new Memory()
  // In a space that is kept on the device a text that the server has opens as the text it is, too.
  const inKept = away && bad() < 0.5
  const ref = draftRefFor('local', 'sp', ID, storage)
  const kept = draftStoreFor(ref, storage)
  // What was on screen when each copy was stored: what it has to be opened on, whatever the copy says of it.
  const truth = new Map<string, string>()
  const store: typeof kept = {
    ...kept,
    write: (d, was) => {
      truth.set(d.token, body)
      return kept.write(d, was)
    },
  }
  // Half of the sequences have copies that do not say what a title was written over.
  const says = away && bad() < 0.5
  // A text of the person's own was given up, by a choice or on another device: what became of each change is not counted.
  let loose = false
  let icons = 0
  let fault: 'before' | 'after' | null = null
  let lost = false
  let gate: { open: () => void; closed: Promise<void> } | null = null
  const ask = async <T>(name: string, f: () => T): Promise<T> => {
    const now = fault
    fault = null
    if (now && name.startsWith('store')) lost = true
    const net = new ApiError(0, 'network', '')
    if (now === 'before') throw net
    let r: T | undefined
    let err: unknown
    try {
      r = structuredClone(f())
    } catch (e) {
      err = e
    }
    log.push(`      ${name}${err ? ' refused' : ''}${now ? ' (answer lost)' : ''} file ${s.at()}`)
    if (gate) await gate.closed
    if (now) throw net
    if (err) throw err as Error
    return r as T
  }
  const api = {
    putDraft: (_: string, i: DraftInput) => ask(`store on ${i.baseRev}`, () => s.put(i)),
    deleteDraft: (_: string, v: string, rev: string) => ask('delete', () => s.remove(v, rev)),
    commit: (_: string, v: string) => ask('commit', () => s.commit(v)),
    getPage: () => ask('get', () => s.get()),
  }

  let c!: SaveController
  let fields!: Fields
  let body = ''
  let edited = false
  let asked = false
  let allowed = false
  let stop = () => {}
  // The next question about two drafts is answered with the other one.
  let theirs = false
  let takes = false
  const question = () => {
    asked = true
    log.push('asked')
  }
  const show = (p: Page) => {
    const plan = planRestore(p, null, toMd, (x) => x)
    fields = plan.kind === 'file' ? fieldsOf(p.meta) : plan.content.fields
    body = plan.kind === 'file' ? p.body : (plan.content.markdown ?? p.body)
    edited = plan.kind !== 'file'
    log.push(`shown ${JSON.stringify(body)}`)
    if (plan.kind === 'conflict') {
      // The icon set twice while the text is on an older rev: the draft says the first, the file the second. That is
      // asked about, though it need not be; anything else in the draft has to merge.
      const d = s.draft
      const icon = s.file.meta.icon
      allowed ||= !!d && d.meta.icon !== icon && !!s.merged(d.baseRev, { ...d, meta: { ...d.meta, icon } })
      question()
    }
  }
  // The page as it was last read, which every opening keeps.
  let seen = { page: structuredClone(s.get()), at: Date.now() }
  const open = () => {
    seen = { page: structuredClone(s.get()), at: Date.now() }
    const { draft, ...page } = s.get()
    const kept = loadDraft(ref, storage)
    const plan = planRestore({ ...page, ...(draft ? { draft } : {}) }, kept, toMd, (x) => x)
    log.push(`open ${page.rev}: ${plan.kind}`)
    const content = plan.kind === 'file' ? null : plan.content
    fields = content ? content.fields : fieldsOf(page.meta)
    body = content?.doc ? toMd(content.doc) : (content?.markdown ?? page.body)
    edited = plan.kind !== 'file' && !(away && plan.kind === 'server')
    c = new SaveController({
      page,
      draft,
      seed: plan.seed,
      draftToken: 'token' in plan ? plan.token : undefined,
      scope: 'sp',
      api,
      read: () => ({ ...fields, body: edited ? body : undefined }),
      drafts: store,
      keepsUnder: says,
      readDraft: () => ({ fields, bodyJson: edited ? doc(body) : undefined }),
      onExternalChange: show,
      onConflict: (info) => {
        log.push(`${info.kind}: ${JSON.stringify(info.theirs.body)}`)
        // Nothing says what became of a store that was never answered and is no draft there: it may be in the
        // file, and since taken out of it.
        allowed ||= lost && !s.draft
        // Nor what the text was that an earlier visit stored, when the server applied it at once.
        allowed ||= plan.kind === 'local' && !!draft?.merged
        question()
        if (info.kind === 'draft' && theirs) takes = true
      },
    })
    if ('dropLocal' in plan && plan.dropLocal && kept) store.clearIf(kept.token)
    c.attach()
    // As the session does it: the header being edited takes the saved key.
    stop = onPageSaved((_, saved, ch) => {
      if (fields.others) fields = { ...fields, others: { ...fields.others, icon: saved.meta.icon } }
      void c.rebaseOnto(saved, ch)
    })
    if (plan.kind === 'local') c.markDirty()
    // A text never sent, on a file that changed since, is asked about.
    if (plan.kind === 'conflict') {
      allowed = true
      question()
    }
  }
  const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
  open()

  const typing = () => {
    if (fields.title !== undefined && rnd() < 0.1) {
      fields = { ...fields, title: change('A', 'title', fields.title) }
      return c.markDirty()
    }
    if (rnd() < 0.1) {
      // A property, as the panel does it: the header as it is shown, with one key changed.
      const others = { ...(fields.others ?? othersOf(c.page.meta)) }
      const k = apart || rnd() < 0.5 ? 'mood' : 'status'
      others[k] = change('A', k, others[k] as string | undefined)
      fields = { ...fields, others }
      return c.markDirty()
    }
    const m = parse(body)
    const mine = [...m.keys()].filter((k) => !apart || k[0] === 'a')
    const r = rnd()
    if (r < 0.3 || mine.length === 0) {
      const k = `a${100 + ++n}`
      m.set(k, change('A', k, undefined))
    } else {
      const k = pick(mine)
      const next = change('A', k, m.get(k), r > 0.85)
      if (r > 0.85) m.delete(k)
      else m.set(k, next)
    }
    body = write(m)
    edited = true
    c.markDirty()
  }
  const other = () => {
    if (rnd() < 0.15) {
      const meta = { ...s.file.meta }
      const was = meta.status as string | undefined
      if (was && rnd() < 0.4) {
        change('B', 'status', was, true)
        delete meta.status
      } else meta.status = change('B', 'status', was)
      s.file = { ...s.file, meta }
    } else {
      const m = parse(s.file.body)
      const his = [...m.keys()].filter((k) => !apart || k[0] !== 'a')
      const r = rnd()
      if (r < 0.3 || his.length === 0) {
        const k = `b${100 + ++n}`
        m.set(k, change('B', k, undefined))
      } else {
        const k = pick(his)
        const next = change('B', k, m.get(k), r > 0.8)
        if (r > 0.8) m.delete(k)
        else m.set(k, next)
      }
      s.file = { ...s.file, body: write(m) }
    }
    log.push(`      file ${s.at()}`)
  }
  // The app is started without a connection, on the page as it was read `at`: it is written on and perhaps killed, while others
  // save, and then the connection is back.
  // As unreadPage has it: what the copy says, and the named fields of the answer where that is of the same file.
  const headerOf = (d: StoredDraft) => {
    const { draft, rev, meta } = seen.page
    const same = (draft?.baseRev ?? rev) === d.baseRev
    return { id: ID, ...(same && meta.title !== undefined ? { title: meta.title } : {}), ...d.header }
  }
  // Says whether it opens to be written on.
  const openAway = (): boolean => {
    const stored = draftsToOpen(ref, storage).local
    const unsent = stored?.confirmed === undefined || inKept ? stored : null
    const opened = unsent ? null : openedCopy(ref, seen, stored, toMd)
    const copy: StoredDraft | undefined = unsent ?? opened?.copy
    const text = copy && (copy.bodyJson ? toMd(copy.bodyJson) : (copy.bodyText ?? bodyUnder(copy, seen.page)))
    if (!copy || text === undefined) {
      if (stored?.bodyJson || !stored) fail('the page does not open')
      log.push('to be read, without a connection')
      return false
    }
    log.push(`open without a connection ${copy.baseRev}: ${unsent ? 'unsent' : 'as it was'} ${JSON.stringify(text)}`)
    if (stored && (unsent || stored.savedAt > seen.at) && truth.get(stored.token) !== text)
      fail(`opened on another text than it was written over: ${JSON.stringify(truth.get(stored.token))}`)
    const { draft: _draft, ...page } = opened?.page ?? {
      ...seen.page,
      rev: copy.baseRev,
      meta: headerOf(copy),
      body: text,
    }
    void _draft
    fields = copy.fields
    body = text
    edited = !!copy.bodyJson || copy.bodyText !== undefined
    // An earlier text was there: whether the server applied it is not always known.
    allowed ||= copy.held !== undefined || copy.lost !== undefined || !!copy.sent?.length
    // Typed with a connection and never sent: on a file that changed since, that is asked about, as at any opening.
    allowed ||= copy.opened === undefined
    c = new SaveController({
      page,
      seed: { lineage: copy.baseRev, ours: copy.sent ?? [], marks: parseMark(copy.mark) },
      draftToken: unsent?.token,
      scope: 'sp',
      api,
      reachable: () => back,
      read: () => ({ ...fields, body: edited ? body : undefined }),
      drafts: store,
      keepsUnder: says,
      readDraft: () => ({ fields, bodyJson: edited ? doc(body) : undefined }),
      onExternalChange: show,
      onConflict: (info) => {
        log.push(`${info.kind}: ${JSON.stringify(info.theirs.body)}`)
        allowed ||= lost && !s.draft
        question()
      },
      unread: {
        error: new ApiError(0, 'network', ''),
        copy,
        ...(opened ? { untouched: true as const } : {}),
        now: () => (opened ? null : copyNow(copy, storage)),
        plan: (p, now, gone) => planReturn(p, now, gone, toMd, (x) => x),
        onRead: (p, plan, later) => {
          log.push(`read ${p.rev}: ${plan.kind}`)
          if (plan.kind === 'file' || ('dropLocal' in plan && plan.dropLocal) || (edited && !later)) return
          fields = plan.content.fields
          body = plan.content.doc ? toMd(plan.content.doc) : (plan.content.markdown ?? p.body)
          edited = true
        },
      },
    })
    c.attach()
    stop = onPageSaved((_, saved, ch) => void c.rebaseOnto(saved, ch))
    return true
  }
  let back = true
  // As editor/draftSender does it, with an answer to everything.
  const sendItself = (d: StoredDraft) => {
    const p = s.get()
    const plan = planRestore(p, d, toMd, (x) => x)
    if (plan.kind !== 'local' || plan.seed.textBase || takenOut(p, d)) return
    const { doc: typed, markdown } = plan.content
    const shown = p.draft && !p.draft.stale ? { ...p, ...p.draft, rev: p.rev } : p
    const input = buildSave(
      shown,
      { ...plan.content.fields, body: typed ? toMd(typed) : d.bodyText === undefined ? shown.body : markdown },
      () => shown.body,
    )
    if (!input) return
    log.push('A: the text goes by itself')
    const { version, stale } = s.put({ ...input, prev: p.draft?.version ?? '', mark: d.mark } as DraftInput)
    if (!stale) confirmDraft(ref, d.token, version, storage)
  }
  const goAway = async () => {
    // (Left with everything sent, or killed with its text a draft on the server.)
    const wrote = loadDraft(ref, storage)
    if (wrote && wrote.confirmed === undefined && bad() < 0.5) return open()
    // Or its text goes by itself later, and it is killed again.
    if (wrote && wrote.confirmed === undefined && bad() < 0.6) sendItself(wrote)
    storage.full = bad() < 0.4
    // (What was read since is not always kept.)
    if (!wrote || bad() < 0.3) seen = { page: structuredClone(s.get()), at: Date.now() }
    await settle(5)
    back = false
    let writes = openAway()
    const again = () => {
      log.push(`A: killed without a connection${storage.full ? ', the storage full' : ''}`)
      c.persistNow()
      c.suspend()
      stop()
      writes = openAway()
    }
    // A title alone, and killed on that: what it was written over is all that says what the next text stands on.
    if (writes && bad() < 0.5) {
      fields = { ...fields, title: change('A', 'title', fields.title) }
      c.markDirty()
      again()
    }
    for (let i = 0; i < 6; i++) {
      const r = bad()
      if (r < 0.4) {
        if (writes && bad() < 0.4) {
          fields = { ...fields, title: change('A', 'title', fields.title) }
          c.markDirty()
        } else if (writes) typing()
      } else if (r < 0.7) other()
      else if (r < 0.8) s.sweep()
      else if (r < 0.9 && writes) again()
      else await settle(6000)
      if (writes && c.state === 'saved' && c.hasUnsaved()) fail('said to be saved')
    }
    storage.full = false
    log.push('the connection is back')
    back = true
    if (writes) c.noticeOnline()
    else open()
    await settle(3000)
  }
  // The same person on another device stores a draft or discards the one there. This one sees it, or asks and is told to take
  // it; and often only the title is written after that.
  const otherDevice = async () => {
    release()
    await settle(1)
    const { draft, ...file } = s.get()
    allowed = true
    if (draft && bad() < 0.4) {
      if (s.draft!.applying) return
      log.push('A on another device: discards the draft')
      loose = true
      s.remove(draft.version, s.at())
    } else {
      const { meta, body: was } = draft ?? file
      const m = parse(was)
      const keys = [...m.keys()].filter((k) => k[0] === 'a')
      const k = keys.length ? keys[Math.floor(bad() * keys.length)] : `a${100 + ++n}`
      m.set(k, change('D', k, m.get(k)))
      const baseRev = draft?.baseRev ?? file.rev
      s.put({ baseRev, meta, body: write(m), prev: draft?.version ?? '', mark: `zzzzzzzz-${++n}` } as DraftInput)
    }
    theirs = true
    c.noticeVisible()
    await settle(6000)
    if (takes) {
      log.push('A takes the draft of the other device')
      loose = true
      // (The choice can raise the next question.)
      asked = false
      c.useTheirs((p) => {
        fields = fieldsOf(p.meta, c.page.meta)
        body = p.body
        edited = false
      })
      await settle(1)
    }
    theirs = takes = false
    if (asked || bad() < 0.3) return
    fields = { ...fields, title: change('A', 'title', fields.title) }
    c.markDirty()
    if (bad() < 0.5) return settle(6000)
    log.push('A: the tab is killed')
    stop()
    c.persistNow()
    c.suspend()
    await settle(1)
    await goAway()
  }
  const release = () => {
    gate?.open()
    gate = null
  }

  for (let i = 0; i < 25 && !asked; i++) {
    if (devices > 1 && !fault && bad() < 0.12) await otherDevice()
    if (asked) break
    const r = rnd()
    if (r < 0.34) typing()
    else if (r < 0.56) other()
    else if (r < 0.7) await settle(pick([300, 1600, 6000]))
    else if (r < 0.76) {
      log.push('A: save version')
      void c.commit()
    } else if (r < 0.82) {
      if (crashes && bad() < 0.5) {
        log.push('the server crashes')
        const had = parse(s.file.body)
        if (bad() < 0.3) {
          s.sweep()
          s.done = undefined
        } else s.crash()
        // Often somebody takes out at once just what the draft had added: the file is what it was before.
        if (bad() < 0.6) {
          const m = parse(s.file.body)
          for (const [k, v] of [...m])
            if (!had.has(k)) {
              change('B', k, v, true)
              m.delete(k)
            }
          s.file = { ...s.file, body: write(m) }
          log.push(`      file ${s.at()}`)
          // And the author types on before anything else happens.
          if (bad() < 0.7) {
            const marked = !!s.draft?.applying && s.draft.baseRev === s.at() && !fault && !gate
            typing()
            await settle(6000)
            // Asked at once, not stored again and again until something else happens.
            if (marked && !asked) fail('nobody asked about a draft that was taken out of the file')
          }
        }
      } else {
        log.push('server commits')
        s.sweep()
      }
    } else if (r < 0.86) {
      log.push('in view again')
      c.noticeVisible()
    } else if (r < 0.9) fault = pick(['before', 'after'])
    else if (r < 0.94 && !gate) {
      let open!: () => void
      const closed = new Promise<void>((f) => (open = f))
      gate = { open, closed }
    } else if (r < 0.965) {
      log.push('A: icon')
      // (Set twice while the text is on an older rev, it is asked about: see `show`.)
      if (away && ++icons > 1) allowed = true
      release()
      const client = {
        getPage: () => Promise.resolve(structuredClone(s.get())),
        savePage: (_: string, x: { baseRev: string } & Text) =>
          Promise.resolve(structuredClone(s.save(x.baseRev, { meta: x.meta, body: x.body }))),
      }
      const icon = `i${++n}`
      const p = saveHeaderKeys(client, 'sp', ID, ['icon'], (m) => void (m.icon = icon)).catch(() => {})
      await settle(1)
      await p
    } else if (!apart || rnd() < 0.5) {
      const killed = rnd() < 0.5
      log.push(killed ? 'A: the tab is killed' : 'A: leaves')
      release()
      stop()
      if (killed) {
        c.persistNow()
        c.suspend()
        // Whatever is out goes unanswered.
        await settle(1)
        asked = false
      } else {
        void c.detach()
        await settle(40_000)
      }
      if (away && !fault) await goAway()
      else open()
    }
    await settle(1)
  }
  release()
  fault = null
  if (!asked) {
    log.push('the end')
    for (let i = 0; i < 6 && !asked; i++) {
      c.noticeOnline()
      void c.commit()
      await settle(40_000)
    }
    if (!asked && (c.state !== 'saved' || s.draft)) fail(`not saved: ${c.state}`)
    c.noticeVisible()
    await settle(10)
  }
  stop()
  c.discard()
  if (asked) {
    if (apart && !allowed && !crashes) fail('asked, though each kept to paragraphs of their own')
    return 'asked'
  }
  if (loose) {
    if (body !== s.file.body) fail(`on screen: ${JSON.stringify(body)}, in the file: ${JSON.stringify(s.file.body)}`)
    return 'done'
  }
  // Whether `o` was written from `p`, on without a deletion between.
  const goesOnFrom = (o: string, p: string) => {
    for (let x = before.get(o); x !== undefined; x = before.get(x)) {
      if (x === p) return true
      if (/:(gone|none)/.test(x)) return false
    }
    return false
  }
  // The values one was written after, up to the last time it was taken away; and whether two have one of them in common.
  const line = (o: string) => {
    const l: string[] = []
    for (let x: string | undefined = o; x !== undefined && (x === o || !/:(gone|none)/.test(x)); x = before.get(x))
      l.push(x)
    return l
  }
  const meets = (o: string, v: string) => {
    const a = new Set(line(v))
    return line(o).some((x) => a.has(x))
  }
  const there = new Map<string, string>([...parse(s.file.body)])
  for (const k of ['title', 'status', 'mood']) if (s.file.meta[k]) there.set(k, String(s.file.meta[k]))
  for (const [k, all] of made) {
    let last = [...all].filter((v) => !from.has(v))
    // A key somebody added and took out again was never there, for whoever set it meanwhile.
    if (last.length > 1 && !start.has(k))
      last = last.filter((v) => {
        if (!v.includes(':gone')) return true
        let p: string | undefined = v
        while ((p = before.get(p!)) && !/:(gone|none)/.test(p));
        return p === undefined || last.every((o) => o.includes(':gone') || !goesOnFrom(o, p!) || meets(o, v))
      })
    const now = there.get(k)
    if (last.length > 1 && !last.every((v) => v.includes(':gone')))
      fail(`${k}: ${last.join(' and ')}, and nobody asked`)
    if (now === undefined ? !last[0].includes(':gone') : now !== last[0]) fail(`${k} is ${now}, not ${last[0]}`)
    there.delete(k)
  }
  if (there.size) fail(`nobody wrote ${[...there.values()].join(', ')}`)
  if (body !== s.file.body) fail(`on screen: ${JSON.stringify(body)}, in the file: ${JSON.stringify(s.file.body)}`)
  return 'done'
}

describe('two people in one page', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  const only = Number(process.env.MERGE_SEED ?? 0)
  const seeds = only
    ? [only]
    : Array.from({ length: Number(process.env.MERGE_RUNS ?? 400) }, (_, i) => i + Number(process.env.MERGE_FROM ?? 1))

  // (The order that seed 700091 found, by name, is in saveController.test.ts: "a draft that was committed, and the page
  // is back at the rev it was typed on".)
  it('a draft that was committed and taken out again does not return', async () => {
    for (const seed of [700091]) await run(seed, false)
  })

  it.each([
    [true, false],
    [false, false],
    [true, true],
    [false, true],
  ])(
    'lose nothing and bring nothing back (each in their own paragraphs: %s, crashes: %s)',
    async (apart, crashes) => {
      const ends = { done: 0, asked: 0 }
      for (const seed of seeds) ends[await run(seed, apart, crashes)]++
      if (only) return
      // Not by asking all the time.
      expect(ends.done / seeds.length).toBeGreaterThan(apart ? 0.6 : 0.1)
    },
    Math.max(60_000, Number(process.env.MERGE_RUNS ?? 0) * 300),
  )

  it.each([
    // The least that has to end without a question.
    [true, 1, 0.6],
    [false, 1, 0.1],
    // Texts of the person's own on two devices are asked about as well.
    [true, 2, 0.2],
    [false, 2, 0.05],
  ])(
    'nor where the page was opened before and is written on without a connection (each in their own paragraphs: %s, devices: %i)',
    async (apart, devices, least) => {
      const ends = { done: 0, asked: 0 }
      for (const seed of seeds) ends[await run(seed, apart, false, true, devices)]++
      if (only) return
      expect(ends.done / seeds.length).toBeGreaterThan(least)
    },
    Math.max(60_000, Number(process.env.MERGE_RUNS ?? 0) * 300),
  )
})
