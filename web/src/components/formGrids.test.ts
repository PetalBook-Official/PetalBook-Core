import { describe, expect, it } from 'vitest'

// A form grid of several columns stretches its cells to the tallest one. A field in a short cell would then spread its
// label and input over the extra height, and the labels of one row would not line up. So a multi-column grid of
// fields is `items-start` (or `items-end`/`items-center` on purpose), and a field's own grid is `content-start` or a flex
// column, which starts at the top and spreads nothing.

const sources = import.meta.glob<string>(['./admin/**/*.tsx', './settings/**/*.tsx', './auth/Field.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
})
// Where another builder is at work.
const skip = (f: string) => /\/admin\/(roles|home)\//.test(f) || f.endsWith('AdminLayout.tsx') || /\.test\./.test(f)

describe('multi-column form grids', () => {
  it('align their cells instead of stretching them', () => {
    const bad: string[] = []
    for (const [f, text] of Object.entries(sources)) {
      if (skip(f)) continue
      text.split('\n').forEach((line, i) => {
        if (!/className="grid /.test(line) || !/(@[a-z0-9]+|sm|md):grid-cols-(2|3|4|\[)/.test(line)) return
        if (/items-(start|end|center)/.test(line)) return
        // Lists of values and rows (not fields) read fine stretched.
        if (/<(dl|ul|li)\b/.test(line)) return
        // A grid that is only data cells: the tile lists and statistics.
        if (/data-slot="(storage-visuals)"|grid-cols-\[auto_|grid-cols-\[8rem/.test(line)) return
        // Rows of a term and its value, and two lists side by side: nothing in them spreads over a taller cell.
        if (/AuditDrawer|StorageBudget/.test(f)) return
        bad.push(`${f}:${i + 1}`)
      })
    }
    expect(bad).toEqual([])
  })

  it('give a field a column of its own that starts at the top', () => {
    expect(sources['./auth/Field.tsx']).toContain('className="flex min-w-0 flex-col gap-1.5"')
    const drawer = sources['./admin/daily/ApiDrawer.tsx']
    expect(drawer).toContain('grid min-w-0 grid-cols-1 content-start gap-1.5')
  })
})
