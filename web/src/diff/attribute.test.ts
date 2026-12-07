import { describe, expect, it } from 'vitest'
import { markdownToDoc } from '@/markdown'
import { diffDocs, projectDoc } from './index'
import { Chain, tintDiff, type Tinted, type StepInfo } from './attribute'
import { attributeRange, MAX_RANGE, type RangeStep } from './range'
import { editorColours } from './colours'
import { DEL, INS, type Node } from './doc'
import { POOL } from './pool'

const doc = (md: string) => markdownToDoc(md)

// Who made what in A to B, going through `versions` made by `by` (one name per version).
function run(a: string, versions: string[], by: string[]): { tinted: Tinted | null; names: string[] } {
  const names = [...new Set(by)]
  const chain = new Chain(doc(a))
  for (const v of versions) chain.push(doc(v))
  const steps: StepInfo[] = by.map((n, i) => ({ editor: names.indexOf(n), at: `2026-12-0${i + 1}T10:00:00Z` }))
  const att = chain.finish(steps)
  const merged = diffDocs(doc(a), doc(versions[versions.length - 1])).doc
  const tinted = att
    ? tintDiff(
        merged,
        att,
        names.map((name, i) => ({ name, colour: i })),
      )
    : null
  return { tinted, names }
}

// The marked text of a tinted document: [kind, text, editor name] for every inserted or deleted span.
function spans(t: Tinted, names: string[]): [string, string, string][] {
  const out: [string, string, string][] = []
  const walk = (n: Node) => {
    if (n.type === 'text') {
      for (const m of n.marks ?? [])
        if (m.type === INS || m.type === DEL)
          out.push([m.type === INS ? 'ins' : 'del', n.text!, names[m.attrs!.editor as number]])
    }
    n.content?.forEach(walk)
  }
  walk(t.doc)
  return out
}

describe('who made a change', () => {
  it('attributes insertions across three editors with overlapping edits', () => {
    const v0 = 'The quick brown fox jumps over the lazy dog.'
    const v1 = 'The quick brown fox jumps over the lazy dog. Ana added this.'
    // Ben inserts in the middle of the text and next to Ana's sentence.
    const v2 = 'The very quick brown fox jumps over the lazy dog. Ana added this.'
    // Cyd replaces a word that Ben did not touch, and edits inside Ana's sentence.
    const v3 = 'The very quick brown cat jumps over the lazy dog. Ana quickly added this.'
    const r = run(v0, [v1, v2, v3], ['Ana', 'Ben', 'Cyd'])
    const s = spans(r.tinted!, r.names)
    expect(s).toContainEqual(['ins', 'very ', 'Ben'])
    expect(s).toContainEqual(['ins', 'cat', 'Cyd'])
    expect(s).toContainEqual(['del', 'fox', 'Cyd'])
    expect(s).toContainEqual(['ins', ' quickly', 'Cyd'])
    // What Ana wrote and nobody changed is hers.
    const ana = s.filter((x) => x[2] === 'Ana' && x[0] === 'ins').map((x) => x[1])
    expect(ana.join('')).toMatch(/Ana|added|this/)
    const t = r.tinted!.tally
    expect(t[r.names.indexOf('Ben')].inserted).toBeGreaterThan(0)
    expect(t[r.names.indexOf('Cyd')].inserted).toBeGreaterThan(0)
  })

  it('a span changed several times keeps its last editor, and one removed again vanishes', () => {
    const r = run('one', ['one two', 'one three', 'one three four'], ['Ana', 'Ben', 'Cyd'])
    const s = spans(r.tinted!, r.names)
    // "two" was Ana's, replaced by Ben: only Ben's "three" is in B. "four" is Cyd's.
    expect(s.some((x) => x[1].includes('two'))).toBe(false)
    expect(s.find((x) => x[1].includes('three'))![2]).toBe('Ben')
    expect(s.find((x) => x[1].includes('four'))![2]).toBe('Cyd')
  })

  it('attributes a deletion to the editor who deleted it', () => {
    const a = 'Alpha beta gamma delta epsilon'
    const r = run(a, ['Alpha gamma delta epsilon', 'Alpha gamma epsilon'], ['Ana', 'Ben'])
    const s = spans(r.tinted!, r.names)
    expect(s.find((x) => x[0] === 'del' && x[1].includes('beta'))![2]).toBe('Ana')
    expect(s.find((x) => x[0] === 'del' && x[1].includes('delta'))![2]).toBe('Ben')
  })

  it('attributes whole blocks, and text of another editor inside them', () => {
    const a = '# Title\n\nThis is the first paragraph of the page.\n\nTail end.'
    const v1 = '# Title\n\nThis is the first paragraph of the page.\n\nCompletely new block of words.\n\nTail end.'
    const v2 =
      '# Title\n\nThis is the first paragraph of the page.\n\nCompletely new block of words and more.\n\nTail end.'
    const v3 = '# Title\n\nCompletely new block of words and more.\n\nTail end.'
    const r = run(a, [v1, v2, v3], ['Ana', 'Ben', 'Cyd'])
    const blocks = r.tinted!.doc.content!
    const who = (n: Node) => (n.attrs?.diffBy ? JSON.parse(String(n.attrs.diffBy)).name : null)
    const gone = blocks.find((b) => b.attrs?.diff === 'del')!
    expect(who(gone)).toBe('Cyd')
    const added = blocks.find((b) => b.attrs?.diff === 'ins')!
    expect(who(added)).toBe('Ana')
    // Ben's words inside Ana's block are marked as his.
    const inner = (added.content ?? []).flatMap((n) => n.marks ?? []).map((m) => m.attrs?.who)
    expect(inner).toContain('Ben')
  })

  it('leaves the comparison as it was: only who and when are added', () => {
    const a = '# T\n\nSome text here.\n\n- one\n- two'
    const v1 = '# T\n\nSome other text here.\n\n- one\n- two\n- three'
    const v2 = '# T2\n\nSome other text.\n\n- one\n- three'
    const r = run(a, [v1, v2], ['Ana', 'Ben'])
    const plain = diffDocs(doc(a), doc(v2)).doc
    expect(JSON.stringify(projectDoc(r.tinted!.doc, 'new'))).toBe(JSON.stringify(projectDoc(plain, 'new')))
    expect(JSON.stringify(projectDoc(r.tinted!.doc, 'old'))).toBe(JSON.stringify(projectDoc(plain, 'old')))
  })

  it('counts the characters each editor added and removed', () => {
    const r = run('abc', ['abc def', 'abc def ghi'], ['Ana', 'Ben'])
    const [ana, ben] = [r.names.indexOf('Ana'), r.names.indexOf('Ben')]
    expect(r.tinted!.tally[ana].inserted + r.tinted!.tally[ben].inserted).toBeGreaterThanOrEqual(6)
    expect(r.tinted!.tally[ben].inserted).toBeGreaterThan(0)
    expect(r.tinted!.tally[ana].deleted + r.tinted!.tally[ben].deleted).toBe(0)
  })

  it('lines up for any pages and any chain of versions (property check)', () => {
    let seed = 7
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), seed % n)
    const page = () =>
      Array.from({ length: 1 + rnd(5) }, () => POOL[rnd(POOL.length)])
        .filter((b) => !b.startsWith('[^1]:'))
        .join('\n\n')
    for (let round = 0; round < 120; round++) {
      const a = page()
      const versions = Array.from({ length: 1 + rnd(4) }, page)
      const by = versions.map(() => ['Ana', 'Ben', 'Cyd'][rnd(3)])
      const r = run(a, versions, by)
      expect(r.tinted, `${JSON.stringify([a, versions])}`).not.toBeNull()
    }
  })
})

describe('colours of editors', () => {
  it('uses the avatar colour of the id, and tells colliding editors apart', () => {
    const c = editorColours([{ name: 'A', id: 'x1' }, { name: 'B', id: 'x1' }, { name: 'C' }])
    expect(new Set(c).size).toBe(3)
    expect(editorColours([{ name: 'A', id: 'x1' }])).toEqual(editorColours([{ name: 'Z', id: 'x1' }]))
  })
})

describe('reading a range of versions', () => {
  const step = (md: string, editor: string, log?: string[], delay = 0): RangeStep => ({
    editor,
    at: '2026-12-01T10:00:00Z',
    load: (signal) =>
      new Promise((resolve, reject) => {
        log?.push(`start ${md}`)
        const t = setTimeout(() => resolve(doc(md)), delay)
        signal.addEventListener('abort', () => (clearTimeout(t), reject(new DOMException('x', 'AbortError'))))
      }),
  })
  const now = () => Promise.resolve()

  it('follows the versions in order whatever order they arrive in', async () => {
    const r = await attributeRange(
      doc('a'),
      [step('a b', 'Ana', undefined, 20), step('a b c', 'Ben', undefined, 0)],
      new AbortController().signal,
      now,
    )
    expect(r!.editors).toEqual(['Ana', 'Ben'])
    expect(Array.from(r!.attribution.inserted).filter((x) => x === 2).length).toBeGreaterThan(0)
  })

  it('has at most three requests out at once', async () => {
    let out = 0
    let most = 0
    const mk = (md: string, editor: string): RangeStep => ({
      editor,
      at: '2026-12-01T10:00:00Z',
      load: async () => {
        out++
        most = Math.max(most, out)
        await new Promise((r) => setTimeout(r, 5))
        out--
        return doc(md)
      },
    })
    const steps = Array.from({ length: 10 }, (_v, i) => mk(`a ${'b '.repeat(i + 1)}`, i % 2 ? 'Ana' : 'Ben'))
    await attributeRange(doc('a'), steps, new AbortController().signal, now)
    expect(most).toBeLessThanOrEqual(3)
    expect(most).toBeGreaterThan(1)
  })

  it('stops when cancelled and asks for nothing more', async () => {
    const log: string[] = []
    const ctl = new AbortController()
    const steps = Array.from({ length: 8 }, (_v, i) => step(`a${'b'.repeat(i)}`, 'Ana', log, 50))
    const p = attributeRange(doc('a'), steps, ctl.signal, now)
    setTimeout(() => ctl.abort(), 10)
    await expect(p).rejects.toMatchObject({ name: 'AbortError' })
    expect(log.length).toBeLessThanOrEqual(3)
    await new Promise((r) => setTimeout(r, 100))
    expect(log.length).toBeLessThanOrEqual(3)
  })

  it('names the limit', () => {
    expect(MAX_RANGE).toBe(30)
  })
})
