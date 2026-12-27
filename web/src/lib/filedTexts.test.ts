// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { rememberUser, spaceApi } from '@/api/client'
import { followServerWrites } from './deviceSides'

const real = globalThis.fetch
afterEach(() => {
  globalThis.fetch = real
  followServerWrites(null)
  localStorage.clear()
})

it('a save that is answered after somebody else has signed in is kept for nobody', async () => {
  const headers = { 'Content-Type': 'application/json', 'PetalBook-API': '1', 'PetalBook-Instance': 'i' }
  rememberUser('A')
  followServerWrites({ keeps: () => true, wrote: () => {} })
  const space = spaceApi('S')
  let answer!: (r: Response) => void
  globalThis.fetch = ((u: string) =>
    String(u).includes('/pages/P')
      ? new Promise<Response>((r) => (answer = r))
      : Promise.resolve(new Response('{}', { headers }))) as typeof fetch
  const save = space.savePage('P', { baseRev: 'r0', meta: {}, body: 'of A' }).catch(() => undefined)
  await expect.poll(() => typeof answer).toBe('function')
  rememberUser('B')
  const page = { id: 'P', rev: 'r1', folder: '', path: 'p.md', updated: '', meta: { id: 'P' }, body: 'of A' }
  answer(new Response(JSON.stringify(page), { headers }))
  await save
  expect(Object.keys({ ...localStorage }).filter((k) => k.startsWith('pb.draft.'))).toEqual([])
})
