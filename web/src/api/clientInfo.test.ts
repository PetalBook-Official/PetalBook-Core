// What every request says about the client, and the number of a request (docs/api.md, "Client information").

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installFakeXhr, FakeXhr } from '@/testing/fakeXhr'
import { clientHeader } from '@/lib/clientInfo'
import { api, ApiError, spaceApi } from './client'
import { LARGE } from './limits'

const realFetch = globalThis.fetch
let off: () => void
let sent: Headers[] = []
let answer: () => Response

const ok = () => new Response('{}', { status: 200, headers: { 'PetalBook-API': '1' } })
const refuse = (body: object, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status: 400, headers: { 'PetalBook-API': '1', ...headers } })

beforeEach(() => {
  off = installFakeXhr()
  sent = []
  answer = ok
  globalThis.fetch = ((_: RequestInfo | URL, init?: RequestInit) => {
    sent.push(new Headers(init?.headers))
    return Promise.resolve(answer())
  }) as typeof fetch
})
afterEach(() => {
  off()
  globalThis.fetch = realFetch
})

const small = () => api.uploadFeedbackScreenshot(new Blob([new Uint8Array(3)], { type: 'image/png' }))
const large = () => api.uploadFeedbackScreenshot(new Blob([new Uint8Array(LARGE + 1)], { type: 'image/png' }))

describe('PetalBook-Client', () => {
  it('is sent with a read, a write and an upload over XMLHttpRequest', async () => {
    await api.meta()
    await spaceApi('default').publishing()
    await small()
    await large()
    expect(FakeXhr.sent).toHaveLength(1)
    expect(sent).toHaveLength(4)
    for (const h of sent) expect(h.get('PetalBook-Client')).toBe(clientHeader())
    expect(FakeXhr.sent[0].requestHeaders['PetalBook-Client']).toBe(clientHeader())
  })
})

describe('the number of a request', () => {
  const failed = async (run: () => Promise<unknown>) => (await run().catch((e: unknown) => e)) as ApiError

  it('is read from the header, over fetch and over XMLHttpRequest, else from the body', async () => {
    answer = () => refuse({ error: 'invalid', request: 'FROMBODY01' }, { 'PetalBook-Request-Number': 'FROMHEAD01' })
    expect((await failed(() => api.meta())).request).toBe('FROMHEAD01')
    expect((await failed(large)).request).toBe('FROMHEAD01')
    answer = () => refuse({ error: 'invalid', request: 'FROMBODY01' })
    expect((await failed(() => api.meta())).request).toBe('FROMBODY01')
    expect((await failed(() => api.meta())).at).toBeGreaterThan(0)
  })

  it('is left out where the server gave none, or what it gave is no number', async () => {
    answer = () => refuse({ error: 'invalid' })
    expect((await failed(() => api.meta())).request).toBeUndefined()
    answer = () => refuse({ error: 'invalid', request: 'x y <b>' })
    expect((await failed(() => api.meta())).request).toBeUndefined()
  })
})
