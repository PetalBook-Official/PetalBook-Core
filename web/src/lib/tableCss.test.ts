// Node's own module: the web app has no Node typings, and the test runs in Node.
// @ts-expect-error TS2591
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The CSS as written: the bundler would hand back the compiled stylesheet.
const css: string = readFileSync('src/index.css', 'utf8')
const block = (sel: string) => css.match(new RegExp(`${sel.replace(/[.]/g, '\\.')}\\s*\\{([^}]*)\\}`))![1]

// A wide table keeps a readable column and scrolls inside its own wrapper (the editor and the reading view share
// these rules); "table-layout: fixed" squeezed eight columns to one letter wide and never scrolled.
describe('tables in the editor and the reading view', () => {
  it('size their columns by content, with a minimum, and scroll in the wrapper', () => {
    expect(block('.pb-prose .tableWrapper')).toMatch(/overflow-x:\s*auto/)
    expect(block('.pb-prose table')).not.toMatch(/table-layout:\s*fixed/)
    expect(block('.pb-prose table')).toMatch(/table-layout:\s*auto/)
    const min = block('.pb-prose th,\n.pb-prose td').match(/min-width:\s*(\d+)em/)
    expect(Number(min?.[1])).toBeGreaterThanOrEqual(6)
  })
})
