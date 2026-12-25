import { afterEach, describe, expect, it } from 'vitest'
import { installFakeShell } from '@/testing/fakeShell'
import { installOwnLinks } from './ownLinks'

const undo: (() => void)[] = []
afterEach(() => {
  while (undo.length) undo.pop()!()
  document.body.innerHTML = ''
})

function open(app: boolean) {
  if (app) undo.push(installFakeShell({ platform: 'ios' }).remove)
  undo.push(installOwnLinks())
  document.body.innerHTML = `
    <a id="own" href="/s/abc/f/Inbox"><span id="word">Inbox</span></a>
    <a id="away" href="https://example.com/x">Example</a>
    <a id="mail" href="mailto:someone@example.com">Mail</a>
    <a id="row" href="/s/abc" draggable="true">A row to move</a>
    <div id="card" draggable="true"><a href="/s/abc/p/1">A card</a></div>`
}
const lifted = (id: string) =>
  document.getElementById(id)!.dispatchEvent(new Event('dragstart', { bubbles: true, cancelable: true }))
const touched = (id: string) => {
  document.getElementById(id)!.dispatchEvent(new Event('touchstart', { bubbles: true }))
  return document.getElementById(id)!.closest('a')!.hasAttribute('data-away')
}

describe('a link to a place in an app', () => {
  it('is not lifted out of the page with its address', () => {
    open(true)
    expect(document.documentElement.hasAttribute('data-app')).toBe(true)
    expect(lifted('own')).toBe(false)
    expect(lifted('word')).toBe(false)
  })
  it('leaves alone what leaves the app and what is moved on purpose', () => {
    open(true)
    expect(['away', 'mail', 'row', 'card'].map(lifted)).toEqual([true, true, true, true])
    expect(['word', 'away', 'mail'].map(touched)).toEqual([false, true, true])
  })
  it('stays a link in a browser', () => {
    open(false)
    expect(document.documentElement.hasAttribute('data-app')).toBe(false)
    expect(lifted('own')).toBe(true)
  })
})
