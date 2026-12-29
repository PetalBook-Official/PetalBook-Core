// A file always goes out as its raw bytes. The apps' web view (a custom address scheme) passes on an ArrayBuffer only:
// a FormData or a Blob body, and so a File, arrives empty and is still answered as if all went well.

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installFakeXhr, FakeXhr } from '@/testing/fakeXhr'
import { adminApi } from './admin'
import { api, spaceApi } from './client'
import { LARGE } from './limits'

const realFetch = globalThis.fetch
let off: () => void
let bodies: unknown[] = []

beforeEach(() => {
  off = installFakeXhr()
  bodies = []
  globalThis.fetch = ((_: RequestInfo | URL, init?: RequestInit) => {
    bodies.push(init?.body)
    return Promise.resolve(new Response('{}', { status: 200, headers: { 'PetalBook-API': '1' } }))
  }) as typeof fetch
})
afterEach(() => {
  off()
  globalThis.fetch = realFetch
})

const senders: [string, (file: File) => Promise<unknown>][] = [
  ['a file of a page', (f) => spaceApi('s').uploadAsset('p', f, f.name)],
  ['an import', (f) => spaceApi('s').importMarkdown(f, { name: f.name })],
  ['a screenshot of feedback', (f) => api.uploadFeedbackScreenshot(f)],
  ['a file of the drop area', (f) => api.dropUpload(f, f.name)],
  ["a person's picture", (f) => api.setAvatar(f)],
  ["a space's icon", (f) => api.setSpaceIconImage('s', f)],
  ["an organization's logo", (f) => adminApi.setTenantLogo('t', f)],
]

describe.each(senders)('%s', (_, send) => {
  // Small goes out over fetch, large over XMLHttpRequest.
  it.each([3, LARGE + 1])('is sent as its %i bytes, in an ArrayBuffer', async (size) => {
    const bytes = new Uint8Array(size).map((_, i) => i % 251)
    await send(new File([bytes], 'a.png', { type: 'image/png' }))
    expect(FakeXhr.sent).toHaveLength(size > LARGE ? 1 : 0)
    expect(bodies).toHaveLength(1)
    expect(Object.prototype.toString.call(bodies[0])).toBe('[object ArrayBuffer]')
    expect(new Uint8Array(bodies[0] as ArrayBuffer)).toEqual(bytes)
  })
})

// A new way to the server would be outside what the tests above see, so it has to be added here on purpose.
describe('the ways to the server', () => {
  const sources = Object.entries(
    import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.*', '!../testing/**', '!../api/fixtures/**'], {
      query: '?raw',
      import: 'default',
      eager: true,
    }),
  )
  const using = (pattern: RegExp) => sources.filter(([, text]) => pattern.test(text)).map(([path]) => path)

  it('are these only', () => {
    expect(sources.length).toBeGreaterThan(100)
    expect(using(/\bnew XMLHttpRequest\b|\bsendBeacon\b/)).toEqual(['./exchange.ts'])
    // The others only ask (GET, or HEAD for why a picture failed; openedFiles for the file that was just shown); the licenses are a file of the build, not the API.
    // The engine is in the app, below /device/api: it is no server, and is sent no file. openFile and deviceLocal (a space as a zip) read
    // one from it.
    expect(using(/(?<![.\w])(?:(?:window|globalThis|self)\.)?fetch\(/).sort()).toEqual([
      '../components/licenses/OpenSourceLicenses.tsx',
      '../lib/brokenPicture.ts',
      '../lib/mcpEndpoint.ts',
      '../lib/openFile.ts',
      '../lib/openedFiles.ts',
      // Reads a shared file from the shell's outbox (/device/share): no server.
      '../lib/sharedSaver.ts',
      './deviceLocal.ts',
      './engine.ts',
      './exchange.ts',
    ])
  })

  it('have no form that carries a file', () => {
    // This one reads the fields of a form in the page.
    expect(using(/\bnew FormData\b/)).toEqual(['../components/ui/filter-chip.tsx'])
    expect(using(/multipart\/form-data|\benc[tT]ype\b/)).toEqual([])
  })
})
