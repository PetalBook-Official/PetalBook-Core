// Connecting GitHub with a code where no browser can come back (docs/api.md, "Identity additions", "GitHub"): the
// server asks GitHub for a code pair, the person enters the user code on GitHub, and the client polls the server
// until they have approved. The server honours GitHub's interval and its `slow_down`, so the client only waits the
// `interval` it is told, each time.
import { request, enc } from './client'
import type { DevicePoll, DeviceStart } from './types'

export const deviceApi = {
  start: (provider: string) =>
    request<DeviceStart>(`/connections/${enc(provider)}/device`, { method: 'POST', body: {} }),
  poll: (provider: string) =>
    request<DevicePoll>(`/connections/${enc(provider)}/device/poll`, { method: 'POST', body: {} }),
}
