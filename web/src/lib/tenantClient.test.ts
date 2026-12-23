import { MutationObserver, QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { request, spaceApi } from '@/api/client'
import { ours } from '@/testing/ours'
import { adoptCurrentPersonId } from './currentPerson'
import { forgetTenantClients, tenantClient } from './tenantClient'

// What an organization's client asks for is its person's: nothing of it goes out once another is signed in.

let sent: string[] = []
const real = globalThis.fetch
beforeEach(() => {
  sent = []
  globalThis.fetch = async (input) => {
    sent.push(String(input))
    return ours('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
})
afterEach(() => {
  globalThis.fetch = real
  adoptCurrentPersonId(null)
  forgetTenantClients()
})

const main = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
const refused = { status: 401 }

const ask = {
  query: (qc: QueryClient) => qc.fetchQuery({ queryKey: ['q'], queryFn: ({ signal }) => request('/a', { signal }) }),
  mutation: (qc: QueryClient) => new MutationObserver(qc, { mutationFn: () => request('/a') }).mutate(),
  'a step after an await': (qc: QueryClient) =>
    qc.fetchQuery({
      queryKey: ['s'],
      queryFn: async ({ signal }) => {
        await Promise.resolve()
        return request('/a', { signal })
      },
    }),
  'a space client made inside': (qc: QueryClient) =>
    new MutationObserver(qc, { mutationFn: async () => spaceApi('s').createPage() }).mutate(),
}

describe('tenantClient', () => {
  for (const [what, run] of Object.entries(ask))
    it(`sends ${what} for its person alone`, async () => {
      adoptCurrentPersonId('b')
      const site = main()
      await expect(run(tenantClient(site, 'a', 't'))).rejects.toMatchObject(refused)
      expect(sent).toEqual([])
      await run(tenantClient(site, 'b', 't'))
      expect(sent).toHaveLength(1)
    })
})
