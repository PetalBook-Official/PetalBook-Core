// @vitest-environment node
// @ts-expect-error: a test runs in Node, whose types the app does not load
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

// A menu or list whose content is all shown must not move under the wheel. `overscroll-behavior: contain` lets a Mac pull
// it past its ends (Firefox also where nothing scrolls), so a pointer gets `none`; a finger keeps the system's give.
it('a list does not move past its ends under a pointer', () => {
  const css: string = readFileSync('src/index.css', 'utf8') as string
  const pointer = [...css.matchAll(/@media \(pointer: fine\) \{\s*\.overscroll-contain \{([^}]*)\}/g)]
  expect(pointer).toHaveLength(1)
  expect(pointer[0][1]).toContain('overscroll-behavior: none')
})
