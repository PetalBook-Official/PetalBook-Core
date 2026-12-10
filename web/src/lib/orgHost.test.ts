import { describe, expect, it } from 'vitest'
import { handoffHost } from './orgHost'

const app = { app: 'app.example.test' }

describe('where the session must go to reach a place', () => {
  it('is nowhere when nobody has an address of their own', () => {
    expect(handoffHost({ home: true }, undefined, 'app.example.test')).toBeNull()
    expect(handoffHost({ home: false }, undefined, 'app.example.test')).toBeNull()
  })
  it("is the organisation's host when it is not the one the page is on", () => {
    expect(handoffHost({ home: false, host: 'acme.example' }, undefined, 'app.example.test')).toBe('acme.example')
    expect(handoffHost({ home: false, host: 'acme.example' }, { app: 'x.example' }, 'globex.example')).toBe(
      'acme.example',
    )
  })
  it('is nowhere for the organisation whose host the page is on', () => {
    expect(handoffHost({ home: false, host: 'acme.example' }, app, 'acme.example')).toBeNull()
  })
  it("is the app's host from an organisation's host, for the home and for an organisation without a host", () => {
    expect(handoffHost({ home: true }, app, 'acme.example')).toBe('app.example.test')
    expect(handoffHost({ home: false }, app, 'acme.example')).toBe('app.example.test')
  })
})
