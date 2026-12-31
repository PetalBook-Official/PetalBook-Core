import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'

let qc: QueryClient
vi.mock('@/lib/tenantClient', async (original) => ({
  ...(await original<typeof import('@/lib/tenantClient')>()),
  appClients: () => [qc],
}))
const { copyMoved } = await import('./hooks')

afterEach(() => qc.clear())

// The request that finds out that there is no connection has not ended when the space goes to the device for it.
it('reads a list of a space from its new side also while the first request for it is failing', async () => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: 'always' } } })
  let side = 'server'
  let fail = () => {}
  const queryFn = vi.fn(() =>
    side === 'server'
      ? new Promise<string>((_, no) => (fail = () => no(new Error('no connection'))))
      : Promise.resolve('of the device'),
  )
  const list = new QueryObserver(qc, { queryKey: ['space', 'S', 'pages'], queryFn })
  const off = list.subscribe(() => undefined)
  side = 'device'
  copyMoved('S')
  fail()
  await vi.waitFor(() => expect(list.getCurrentResult().data).toBe('of the device'))
  expect(queryFn).toHaveBeenCalledTimes(2)
  off()
})
