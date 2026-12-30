// What every request says about the client, and the number of a request (docs/api.md, "Client information").

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installFakeShell } from '@/testing/fakeShell'
import { installFakeXhr, FakeXhr } from '@/testing/fakeXhr'
import { apiErrorText } from '@/i18n/apiErrors'
import { tcn } from '@/i18n/connection'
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

describe('an app whose shell says its version only when it is asked', () => {
  it('asks nothing of the server before', async () => {
    const shell = installFakeShell({ calls: ['shell.info'], answers: { 'shell.info': { app: '1.2.0', bridge: 1 } } })
    try {
      await small()
      await api.meta()
      expect(sent.map((h) => h.get('PetalBook-Client')?.split(' ')[0])).toEqual(['desktop/1.2.0', 'desktop/1.2.0'])
    } finally {
      shell.remove()
    }
  })
})

describe('a 426', () => {
  const old = apiErrorText('client_too_old', {})
  it.each([
    ['client_too_old', old],
    ['interface_too_old', tcn.old.interface.title],
    ['of_a_later_server', old],
  ])('%s: nothing went out, and what to do is said', async (code, says) => {
    answer = () => new Response(JSON.stringify({ error: code }), { status: 426, headers: { 'PetalBook-API': '1' } })
    const refused = (await small().catch((e: unknown) => e)) as ApiError
    expect([refused.status, refused.lost, refused.message]).toEqual([426, 'notSent', says])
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
