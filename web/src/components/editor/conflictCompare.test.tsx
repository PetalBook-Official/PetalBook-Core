// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { click, installDomShims, mount, type FxMounted } from '@/testing/harness'
import type { ConflictInfo } from '@/editor/saveController'
import { t } from '@/i18n'
import { blocksOf, compareFields, compareText, LONG_LINE, rowsOf, type Row } from './conflictCompare'
import { ConflictDialog } from './ConflictDialog'

// Only what differs is shown, with how much is left out, until the full text is asked for.

beforeAll(installDomShims)
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const info = (mine: Partial<ConflictInfo['mine']>, body = '', meta: Record<string, unknown> = {}): ConflictInfo => ({
  kind: 'file',
  theirs: {
    id: 'P1',
    path: 'a.md',
    folder: '',
    rev: 'r2',
    updated: '2026-12-01T08:00:00Z',
    meta: { id: 'P1', title: 'T', ...meta },
    body,
  },
  mine: { title: 'T', subtitle: '', source: [], tags: [], body, ...mine },
})
const numbered = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`)
const brief = (rows: Row[]) => rows.map((r) => (r.kind === 'gap' ? `(${r.count})` : r.differs ? `*${r.text}` : r.text))

describe('the lines of a conflict', () => {
  const theirs = numbered(12)
  const mine = theirs.map((l, i) => (i === 5 ? 'changed' : l))
  const ops = compareText(info({ body: mine.join('\n') }, theirs.join('\n')))

  it('keeps two lines around a change and counts the rest, each side with its own line', () => {
    expect(brief(rowsOf(ops, 'mine', false))).toEqual([
      '(3)',
      'line 4',
      'line 5',
      '*changed',
      'line 7',
      'line 8',
      '(4)',
    ])
    expect(brief(rowsOf(ops, 'theirs', false))).toEqual([
      '(3)',
      'line 4',
      'line 5',
      '*line 6',
      'line 7',
      'line 8',
      '(4)',
    ])
  })

  it('keeps every line when the full text is asked for', () => {
    expect(rowsOf(ops, 'mine', true)).toHaveLength(12)
  })

  it('shows a single line rather than saying that one was left out', () => {
    const same = numbered(4)
    const one = compareText(info({ body: [...same, 'x'].join('\n') }, [...same, 'y'].join('\n')))
    expect(brief(rowsOf(one, 'mine', false))).toEqual(['(2)', 'line 3', 'line 4', '*x'])
    const three = compareText(info({ body: 'a\nb\nc\nx' }, 'a\nb\nc\ny'))
    expect(brief(rowsOf(three, 'mine', false))).toEqual(['a', 'b', 'c', '*x'])
  })

  it('cuts a long unchanged line short until the full text is asked for, and never a differing one', () => {
    const long = 'a'.repeat(1000)
    const cut = compareText(info({ body: `${long}\n${long}b` }, `${long}\n${long}c`))
    const [kept, differing] = rowsOf(cut, 'mine', false) as { text: string }[]
    expect(kept.text).toHaveLength(LONG_LINE + 1)
    expect(differing.text).toHaveLength(1001)
    expect((rowsOf(cut, 'mine', true)[0] as { text: string }).text).toHaveLength(1000)
  })

  it('compares the other properties where the copy has its own', () => {
    const fields = compareFields(info({ others: { icon: 'b', created: 'then' } }, '', { icon: 'a', created: 'then' }))
    expect(fields.filter((f) => f.differs).map((f) => [f.key, f.mine, f.theirs])).toEqual([['icon', 'b', 'a']])
    expect(compareFields(info({}, '', { icon: 'a' })).some((f) => f.differs)).toBe(false)
  })

  // Keeping this text replaces the other draft, and with it the properties that draft alone changed.
  it('compares the properties of another draft with those of the file, where the text here has none of its own', () => {
    const draft: ConflictInfo = {
      ...info({}, '', { icon: 'b', page_width: 'full' }),
      kind: 'draft',
      fileMeta: { id: 'P1', title: 'T', icon: 'a' },
    }
    expect(
      compareFields(draft)
        .filter((f) => f.differs)
        .map((f) => [f.key, f.mine, f.theirs]),
    ).toEqual([
      ['icon', 'a', 'b'],
      ['page_width', '', t.pageWidth.full],
    ])
  })
})

describe('the conflict dialog, folded', () => {
  const open = async (i: ConflictInfo) => {
    m = await mount(
      <ConflictDialog open onOpenChange={() => {}} info={i} onKeepMine={() => {}} onUseTheirs={() => {}} />,
      { fixtures: true },
    )
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
    const toggle = () =>
      [...dialog.querySelectorAll('button')].find((b) =>
        [t.conflict.showAll, t.conflict.showDifferences].includes(b.textContent!),
      )
    return { dialog, toggle }
  }

  it('shows what differs, and everything after one tap', async () => {
    const theirs = numbered(40).join('\n')
    const d = await open(info({ body: theirs.replace('line 20', 'mine 20') }, theirs))
    expect(d.dialog.textContent).toContain(t.conflict.skipped(17))
    expect(d.dialog.querySelectorAll('[data-body] > div')).toHaveLength(14)
    await click(d.toggle()!)
    // Its words say what a tap does; a state beside them would say the opposite.
    expect(d.toggle()!.textContent).toBe(t.conflict.showDifferences)
    expect(d.toggle()!.hasAttribute('aria-expanded')).toBe(false)
    expect(d.dialog.querySelectorAll('[data-body] > div')).toHaveLength(80)
    expect(d.dialog.querySelector('[data-gap]')).toBeNull()
  })

  // The rows of the text of this side as they are drawn: `[..]` is one coloured block, `|` a break in it, `_` a blank row.
  const drawn = async (mine: string, theirs: string, all = false) => {
    const d = await open(info({ body: mine }, theirs))
    if (all) await click(d.toggle()!)
    const rows = [...d.dialog.querySelector('[data-body]')!.children] as HTMLElement[]
    const line = (e: Element) => e.textContent!.trim() || '_'
    return rows.map((r) => {
      if (r.hasAttribute('data-gap')) return '...'
      return r.hasAttribute('data-differs')
        ? `[${[...r.querySelectorAll('[data-line]')].map(line).join('|')}]`
        : line(r)
    })
  }

  it.each([
    ['a blank line before a new paragraph is not coloured', 'a\n\nnew\nz', 'a\nz', ['a', '_', '[new]', 'z']],
    ['nor one after it', 'a\nnew\n\nz', 'a\nz', ['a', '[new]', '_', 'z']],
    ['one between two new lines is', 'a\n\nnew\n\nmore\n\nz', 'a\nz', ['a', '_', '[new|_|more]', '_', 'z']],
    ['lines of spaces are blank', 'a\n  \nnew\nz', 'a\nz', ['a', '_', '[new]', 'z']],
    ['blank lines alone still show', 'a\n\n\nz', 'a\nz', ['a', '[_|_]', 'z']],
    ['at the start of the box there is no blank row', '\nnew\nz', 'z', ['[new]', 'z']],
    ['nor at its end', 'a\n\nnew\n\n', 'a', ['a', '_', '[new]']],
  ])('%s', async (_, mine, theirs, rows) => {
    expect(await drawn(mine, theirs)).toEqual(rows)
  })

  it('draws a changed run beside what is left out, and all of it in the full text', async () => {
    const theirs = numbered(12)
    const mine = [...theirs.slice(0, 6), '', 'new', '', ...theirs.slice(6)]
    const rows = ['line 5', 'line 6', '_', '[new]', '_', 'line 7', 'line 8']
    expect(await drawn(mine.join('\n'), theirs.join('\n'))).toEqual(['...', ...rows, '...'])
    await m!.unmount()
    expect(await drawn(mine.join('\n'), theirs.join('\n'), true)).toHaveLength(15)
  })

  it('leaves no blank row between a changed run and what is left out', () => {
    const line = (text: string, differs = true): Row => ({ kind: 'line', text, differs })
    const gap: Row = { kind: 'gap', count: 3 }
    expect(blocksOf([gap, line(''), line('x'), line(''), gap])).toEqual([gap, { kind: 'run', lines: ['x'] }, gap])
  })

  it('shows no text when only the title differs, and says so', async () => {
    const d = await open(info({ title: 'Mine' }, 'same\n'))
    expect(d.dialog.querySelector('[data-body]')).toBeNull()
    expect(d.dialog.textContent).toContain(t.conflict.sameText)
    expect(d.dialog.textContent).toContain('Mine')
    await click(d.toggle()!)
    expect(d.dialog.querySelectorAll('[data-body]')).toHaveLength(2)
  })

  it('offers no toggle when nothing is left out', async () => {
    const d = await open(info({ title: 'Mine', body: 'a\n' }, 'b\n', {}))
    expect(d.toggle()).toBeUndefined()
  })

  it('does not call two texts the same when the last line break differs', async () => {
    const i = info({ body: 'x' }, 'x\n')
    const d = await open(i)
    expect(d.dialog.textContent).toContain(t.conflict.endOnly)
    expect(d.dialog.textContent).not.toContain(t.conflict.sameText)
    expect(d.dialog.textContent).not.toContain(t.conflict.nothingDiffers)
  })

  it('says that a side is empty', async () => {
    const d = await open(info({ title: 'Mine', body: '' }, 'b\n'))
    expect(d.dialog.querySelector('[data-body]')!.textContent).toBe(t.conflict.none)
  })
})
