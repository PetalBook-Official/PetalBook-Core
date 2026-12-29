// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { api } from './client'
import { keys, useCreateLocalSpace, useCreateSpace } from './hooks'
import type { SpaceInfo } from './types'

const space = (id: string, name: string, personal = false) => ({ id, name, personal }) as SpaceInfo
const mine = space('p', 'My notes', true)
const made = space('n', 'New')

// A connection that comes back reads the list anew, and it has the new space before the request that made it is answered:
// the space was in the list twice, both of them as the one in use.
it.each([
  ['a space of the server', 'createSpace'],
  ['a space of this device', 'createLocalSpace'],
] as const)('has %s in the list once, also when the list was read anew before the answer', async (_, call) => {
  const client = new QueryClient()
  client.setQueryData(keys.spaces, { spaces: [mine] })
  vi.spyOn(api, call).mockImplementation(() => {
    client.setQueryData(keys.spaces, { spaces: [mine, made, space('z', 'Zoo')] })
    return Promise.resolve({ ...made, pinned: false })
  })
  let create = () => Promise.resolve<unknown>(null)
  function Caller() {
    const server = useCreateSpace()
    const local = useCreateLocalSpace()
    create = () => (call === 'createSpace' ? server.mutateAsync('New') : local.mutateAsync({ name: 'New' }))
    return null
  }
  const root = createRoot(document.createElement('div'))
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <Caller />
      </QueryClientProvider>,
    ),
  )
  await act(() => create())
  const ids = () => client.getQueryData<{ spaces: SpaceInfo[] }>(keys.spaces)!.spaces.map((s) => s.id)
  expect(ids()).toEqual(['p', 'n', 'z'])
  act(() => root.unmount())
})
