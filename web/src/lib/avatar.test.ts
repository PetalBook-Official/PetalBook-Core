// Node's own module: the web app has no Node typings, and the test runs in Node.
// @ts-expect-error TS2591
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { AVATAR_COLOURS, avatarOf, colourOf, initialsOf } from './avatar'
import { contrast } from './contrast'

describe('the default avatar mirrors the server', () => {
  // The cases of the server's own test (internal/avatar, TestDefaultInitials).
  it.each([
    ['Tang Wei', 'tw', 'TW'],
    ['kazuha', 'k', 'K'],
    ['  ada   king lovelace ', 'x', 'AL'],
    ['何小明', 'x', '小明'],
    ['张伟', 'x', '张伟'],
    ['王', 'x', '王'],
    ['欧阳娜娜', 'x', '娜娜'],
    ['田中 太郎', 'x', '太郎'],
    ['山田花子', 'x', '花子'],
    ['김민수', 'x', '민수'],
    ['Élodie', 'x', 'É'],
    ['', 'kazuha', 'K'],
    ['🌸', 'tang', 'T'],
    ['', '', '?'],
  ])('%j (%j) shows %j', (name, username, want) => {
    expect(initialsOf(name, username)).toBe(want)
  })

  // Computed with the server's function (FNV-1a 32 over the id, modulo twelve).
  it.each([
    ['01JD3K8Q7Z', 0],
    ['01JD3K8Q7Y', 9],
    ['a', 4],
    ['b', 1],
    ['id', 0],
    ['01JD3K7A2M', 7],
    ['用户一', 11],
  ])('the colour of %j is %i', (id, want) => {
    expect(colourOf(id)).toBe(want)
  })

  it('keeps the avatar the server sent', () => {
    expect(avatarOf({ id: 'u', name: 'A B', avatar: { url: '/x?v=1' } })).toEqual({ url: '/x?v=1' })
    expect(avatarOf({ id: 'a', name: 'Tang Wei' })).toEqual({ initials: 'TW', colour: 4 })
  })
})

// The twelve colours are CSS variables in both themes (index.css); the initials keep their contrast on each.
describe('the twelve avatar colours', () => {
  // index.css as written: the bundler would hand back the compiled stylesheet.
  const css: string = readFileSync('src/index.css', 'utf8')
  const block = (selector: string) => {
    const start = css.indexOf(`\n${selector} {\n    --avatar-1-bg`)
    if (start < 0) throw new Error(`no ${selector} block with the avatar colours`)
    const body = css.slice(start, css.indexOf('\n}', start))
    return Object.fromEntries(
      [...body.matchAll(/--avatar-(\d+-(?:bg|fg)):\s*(#[0-9a-f]{6})/gi)].map((x) => [x[1], x[2]]),
    )
  }
  for (const [theme, selector] of [
    ['light', ':root'],
    ['dark', '.dark'],
  ] as const) {
    it(`has all twelve with 4.5:1 contrast in the ${theme} theme`, () => {
      const v = block(selector)
      expect(Object.keys(v)).toHaveLength(AVATAR_COLOURS * 2)
      for (let i = 1; i <= AVATAR_COLOURS; i++) {
        expect(contrast(v[`${i}-bg`], v[`${i}-fg`]), `colour ${i}`).toBeGreaterThanOrEqual(4.5)
      }
      expect(new Set(Object.values(v)).size).toBe(AVATAR_COLOURS * 2)
    })
  }
})
