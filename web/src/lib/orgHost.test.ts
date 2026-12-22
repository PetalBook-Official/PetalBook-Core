// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { hostReturn, moveTo } from './orgHost'
import { APP_PAGES, pageAt } from '@/testing/pageAddress'

const app = { app: 'app.example.test' }
const proto = window.location.protocol

describe('how the browser gets to a place', () => {
  it('is nowhere when nobody has an address of their own', () => {
    expect(moveTo({ home: true }, undefined, 'app.example.test')).toBeNull()
    expect(moveTo({ home: false }, undefined, 'app.example.test')).toBeNull()
  })
  it("is a handoff to the organization's host from the app's host", () => {
    expect(moveTo({ home: false, host: 'acme.example' }, undefined, 'app.example.test')).toEqual({
      kind: 'handoff',
      host: 'acme.example',
    })
  })
  it('is nowhere for the organization whose host the page is on', () => {
    expect(moveTo({ home: false, host: 'acme.example' }, undefined, 'acme.example')).toBeNull()
    expect(moveTo({ home: false, host: 'acme.example' }, app, 'acme.example')).toBeNull()
  })
  it("is the other place's origin from an organization's host, never a handoff", () => {
    expect(moveTo({ home: true }, app, 'acme.example')).toEqual({ kind: 'go', url: `${proto}//app.example.test/` })
    expect(moveTo({ home: false }, app, 'acme.example')).toEqual({ kind: 'go', url: `${proto}//app.example.test/` })
    expect(moveTo({ home: false, host: 'globex.example' }, app, 'acme.example')).toEqual({
      kind: 'go',
      url: `${proto}//globex.example/`,
    })
  })
})

describe.each(APP_PAGES)('in an app, at %s', (page) => {
  let back: (() => void) | undefined
  beforeEach(() => void (back = pageAt(page)))
  afterEach(() => back?.())
  it("stays where it is: an app never loads an organization's host", () => {
    expect(moveTo({ home: false, host: 'acme.example' }, undefined, window.location.host)).toBeNull()
  })
})

describe('a return to an organization host', () => {
  const tenants = [{ host: 'acme.example' }, {}, { host: 'globex.example:8443' }]
  it("is the host and the path inside it, for a host of one of the person's organizations", () => {
    expect(hostReturn('https://acme.example/s/abc?x=1#top', tenants)).toEqual({
      host: 'acme.example',
      next: '/s/abc?x=1',
    })
    expect(hostReturn('https://globex.example:8443/', tenants)).toEqual({ host: 'globex.example:8443', next: '/' })
  })
  it('is nothing for any other address', () => {
    for (const raw of [
      'https://evil.example/',
      'https://acme.example.evil.example/',
      'https://globex.example/',
      '//acme.example/',
      '/s/abc',
      'javascript:alert(1)',
      'not a url',
      '',
      null,
    ])
      expect(hostReturn(raw, tenants), String(raw)).toBeNull()
    expect(hostReturn('https://acme.example/', undefined)).toBeNull()
  })
})
