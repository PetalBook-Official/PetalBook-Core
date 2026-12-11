// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { copyText } from './clipboard'
import { asLink, dragCarries, expiringNow, isShown, pastedName, safeHref } from './helpers'

describe('what is a link', () => {
  it.each([
    ['https://example.org/a?b=c', 'https://example.org/a?b=c'],
    ['  http://localhost:3000/x  ', 'http://localhost:3000/x'],
  ])('%s is one', (given, link) => expect(asLink(given)).toBe(link))
  it.each([
    'two words https://example.org',
    'javascript:alert(1)',
    'data:text/html,hi',
    'ftp://example.org/x',
    'https:///nohost',
    'example.org',
    '',
    `https://example.org/${'a'.repeat(2100)}`,
  ])('%s is not', (given) => expect(asLink(given)).toBeNull())
  it('puts only an http(s) address in an anchor', () => {
    expect(safeHref('https://example.org')).toBe('https://example.org')
    expect(safeHref('javascript:alert(1)')).toBeNull()
    expect(safeHref(undefined)).toBeNull()
  })
})

describe('files', () => {
  it('names a pasted picture for the moment, and leaves a real name', () => {
    const at = new Date(2026, 11, 11, 9, 5, 3)
    expect(pastedName(new File([''], 'image.png', { type: 'image/png' }), at)).toBe('pasted-20261211-090503.png')
    expect(pastedName(new File([''], '', { type: 'image/jpeg' }), at)).toBe('pasted-20261211-090503.jpg')
    expect(pastedName(new File([''], 'holiday.png', { type: 'image/png' }), at)).toBe('holiday.png')
  })
  it('shows only the pictures the server may serve inline', () => {
    expect(['image/png', 'image/jpeg', 'image/gif', 'image/webp'].every(isShown)).toBe(true)
    expect(isShown('image/svg+xml')).toBe(false)
    expect(isShown('text/html')).toBe(false)
    expect(isShown(undefined)).toBe(false)
  })
  it('knows a drag that carries something to drop', () => {
    expect(dragCarries({ types: ['Files'] } as unknown as DataTransfer)).toBe(true)
    expect(dragCarries({ types: ['text/uri-list'] } as unknown as DataTransfer)).toBe(true)
    expect(dragCarries({ types: ['application/x-other'] } as unknown as DataTransfer)).toBe(false)
    expect(dragCarries(null)).toBe(false)
  })
})

describe('copying text where browsers differ', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('uses the clipboard API when there is one', async () => {
    const writeText = vi.fn(async () => undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    expect(await copyText('x')).toBe(true)
    expect(writeText).toHaveBeenCalledWith('x')
  })
  it('falls back to a selection and the copy command when the API is refused or missing (Firefox, Safari)', async () => {
    document.execCommand = vi.fn(() => true)
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn(async () => Promise.reject(new Error('no'))) } })
    expect(await copyText('y')).toBe(true)
    expect(document.execCommand).toHaveBeenCalledWith('copy')
    vi.stubGlobal('navigator', {})
    expect(await copyText('z')).toBe(true)
    expect(document.querySelector('textarea')).toBeNull()
  })
  it('says no when nothing works, for the caller to select the text', async () => {
    document.execCommand = vi.fn(() => false)
    vi.stubGlobal('navigator', {})
    expect(await copyText('w')).toBe(false)
  })
})

describe('what a shorter expiry deletes now', () => {
  const DAY = 24 * 3_600_000
  const now = Date.parse('2026-12-11T12:00:00Z')
  const at = (ms: number) => new Date(ms).toISOString()
  // An item made `age` days ago under 7 days (its expiry is made + 7 days).
  const item = (age: number, pinned = false) => ({
    pinned,
    created: at(now - age * DAY),
    expires: pinned ? null : at(now - age * DAY + 7 * DAY),
  })
  it('counts the unpinned items older than the new choice', () => {
    expect(expiringNow([item(0.5), item(2), item(5), item(9, true)], 7, 1, now)).toBe(2)
    expect(expiringNow([item(0.5), item(2), item(5)], 7, 30, now)).toBe(0)
  })
  it('deletes nothing for never, and counts from the made time when there was no expiry', () => {
    expect(expiringNow([item(5)], 7, 0, now)).toBe(0)
    const never = { pinned: false, created: at(now - 5 * DAY), expires: null }
    expect(expiringNow([never], 0, 7, now)).toBe(0)
    expect(expiringNow([never], 0, 1, now)).toBe(1)
  })
  it('counts from the last unpinning, which the expiry carries', () => {
    // Made 5 days ago, unpinned an hour ago: its expiry is 7 days from the hour.
    const unpinned = { pinned: false, created: at(now - 5 * DAY), expires: at(now - 3_600_000 + 7 * DAY) }
    expect(expiringNow([unpinned], 7, 1, now)).toBe(0)
  })
})
