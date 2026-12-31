// @ts-expect-error: a test runs in Node, whose types the app does not load
import { readFileSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'
import { installFakeShell } from '@/testing/fakeShell'
import { iconZoom, installIconSize, MOST } from './iconSize'

const html = document.documentElement
afterEach(() => {
  vi.restoreAllMocks()
  document.querySelector('[data-text-size]')?.remove()
  html.removeAttribute('data-large-icons')
  html.style.removeProperty('--icon-zoom')
})
const line = (height: number) =>
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ height } as DOMRect)

it('grows an icon as its words grow, up to half as large again, and never makes it smaller', () => {
  expect([16, 18.4, 24, 32, 12].map(iconZoom)).toEqual([1, 1.15, MOST, MOST, 1])
})

it('leaves the pages of a browser alone, where the browser enlarges everything', () => {
  installIconSize()
  expect(document.querySelector('[data-text-size]')).toBeNull()
})

it('says nothing at the normal size', () => {
  installFakeShell({ platform: 'android' })
  line(16)
  installIconSize()
  expect(html.hasAttribute('data-large-icons')).toBe(false)
  expect(html.style.getPropertyValue('--icon-zoom')).toBe('')
})

it('says by how much in large text', () => {
  installFakeShell({ platform: 'android' })
  line(20.8)
  installIconSize()
  expect(html.hasAttribute('data-large-icons')).toBe(true)
  expect(html.style.getPropertyValue('--icon-zoom')).toBe('1.3')
})

it('never enlarges an icon twice', () => {
  const css = readFileSync('src/icons.css', 'utf8')
  expect(css).toMatch(
    /:is\(\[data-icon-box\], \[data-slot="checkbox"\], \[data-slot="bottom-bar"\]\) :is\(svg, img\) \{\s*zoom: 1;/,
  )
})
