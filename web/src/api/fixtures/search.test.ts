import { describe, expect, it } from 'vitest'
import { addSpaces } from './data/scenes'
import { createFixtureServer } from './server'

// The fixtures' GET /api/search answers as docs/api.md, "Searching every space", says.

const many = () =>
  createFixtureServer({
    mode: 'accounts',
    signedIn: true,
    data: (d) =>
      addSpaces(d, 24, { pages: true, pinned: [3, 0], visits: [5, null, 60, null, 120], names: ['Zebra', 'Apple'] }),
  })

type Answer = {
  groups: { space: { id: string; name: string }; items: { id: string }[]; more: boolean }[]
  searched: number
  total: number
  next: string
  skipped: { archived: number; disabled: number }
}
const search = (fx: ReturnType<typeof createFixtureServer>, q: string, cursor = '') =>
  fx.call('GET', `/api/search?q=${encodeURIComponent(q)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`) as {
    status: number
    body: Answer
  }

describe('GET /api/search in the fixtures', () => {
  it('groups by space, at most five of each, and says when a space has more', () => {
    const fx = many()
    const { status, body } = search(fx, 'notes')
    expect(status).toBe(200)
    expect(body.groups.length).toBeGreaterThan(1)
    for (const g of body.groups) {
      expect(g.items.length).toBeLessThanOrEqual(5)
      expect(g.items.length).toBeGreaterThan(0)
    }
    expect(body.groups.some((g) => g.more)).toBe(true)
    // Only a space that was cut at five says there is more.
    for (const g of body.groups) if (g.more) expect(g.items).toHaveLength(5)
    expect(body.groups.filter((g) => !g.more).every((g) => g.items.length <= 5)).toBe(true)
  })

  it('takes the spaces visited, then pinned, then by name', () => {
    const fx = many()
    const spaces = fx.call('GET', '/api/spaces').body.spaces as {
      id: string
      name: string
      pinnedAt: string | null
      visitedAt: string | null
    }[]
    const rank = (s: (typeof spaces)[number]) => (s.visitedAt ? 0 : s.pinnedAt ? 1 : 2)
    const expected = [...spaces]
      .sort(
        (a, b) =>
          rank(a) - rank(b) ||
          (rank(a) === 0
            ? Date.parse(b.visitedAt!) - Date.parse(a.visitedAt!)
            : rank(a) === 1
              ? Date.parse(a.pinnedAt!) - Date.parse(b.pinnedAt!)
              : a.name.localeCompare(b.name)),
      )
      .map((s) => s.id)
    const got = search(fx, 'notes').body.groups.map((g) => g.space.id)
    // The groups are those of the first spaces in that order (the ones with no match have none).
    expect(got).toEqual(expected.filter((id) => got.includes(id)))
    expect(got.length).toBeGreaterThan(3)
  })

  it('stops after a number of spaces with a cursor, and the cursor goes on to the end', () => {
    const fx = many()
    const first = search(fx, 'notes').body
    expect(first.total).toBe(25)
    expect(first.searched).toBeLessThan(first.total)
    expect(first.next).not.toBe('')
    const second = search(fx, 'notes', first.next).body
    expect(second.searched).toBeGreaterThan(first.searched)
    expect(second.total).toBe(25)
    const ids = [...first.groups, ...second.groups].map((g) => g.space.id)
    expect(new Set(ids).size).toBe(ids.length)
    let last = second
    for (let i = 0; i < 5 && last.next; i++) last = search(fx, 'notes', last.next).body
    expect(last).toMatchObject({ next: '', searched: 25, total: 25 })
  })

  it('refuses a text of the wrong length and a cursor that is not for this text', () => {
    const fx = many()
    for (const q of ['', 'a', 'x'.repeat(201)]) expect(fx.call('GET', `/api/search?q=${q}`).status).toBe(400)
    const first = search(fx, 'notes').body
    expect(search(fx, 'other text', first.next).status).toBe(400)
    expect(fx.call('GET', '/api/search?q=notes&cursor=garbage').status).toBe(400)
  })

  it('counts a disabled space as skipped and leaves it out', () => {
    const fx = createFixtureServer({
      mode: 'accounts',
      signedIn: true,
      data: (d) => {
        addSpaces(d, 2, { pages: true })
        d.spaces[1].info.disabled = true
      },
    })
    const { body } = search(fx, 'notes')
    expect(body.skipped).toEqual({ archived: 0, disabled: 1 })
    expect(body.total).toBe(2)
    expect(body.groups.map((g) => g.space.id)).not.toContain(fx.data.spaces[1].info.id)
  })

  it('searches the one space of an engine of one space, in the same shape', () => {
    const fx = createFixtureServer({})
    const title = fx.data.spaces[0].pages.find((p) => typeof p.meta.title === 'string')!.meta.title as string
    const { status, body } = search(fx, title)
    expect(status).toBe(200)
    expect(body).toMatchObject({ total: 1, searched: 1, next: '', skipped: { archived: 0, disabled: 0 } })
    expect(body.groups).toHaveLength(1)
    expect(body.groups[0].items.length).toBeGreaterThan(0)
    expect(search(fx, 'zzzzzz-nothing').body.groups).toEqual([])
  })
})
