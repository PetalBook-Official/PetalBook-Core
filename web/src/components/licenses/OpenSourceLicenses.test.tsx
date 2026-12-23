// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { tl } from '@/i18n/licenses'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { OpenSourceLicenses } from './OpenSourceLicenses'

beforeAll(installDomShims)

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.unstubAllGlobals()
})

const entries = [
  { name: 'pkg-a', version: '1.0.0', license: 'MIT', text: 'Copyright A' },
  { name: 'pkg-b', version: '2.0.0', license: 'ISC', text: 'Copyright B' },
]

const button = (text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes(text))
const dialog = () => document.querySelector<HTMLElement>('[data-slot="licenses-dialog"]')

describe('open source licenses', () => {
  it('reads the list only when opened, and shows a text when its row is pressed', async () => {
    m = await mount(<OpenSourceLicenses />, { fixtures: true })
    const read = vi.fn(async () => new Response(JSON.stringify(entries)))
    vi.stubGlobal('fetch', read)
    expect(read).not.toHaveBeenCalled()
    await click(button(tl.title)!)
    await settle(() => !!button('pkg-a'), 'the list')
    expect(read).toHaveBeenCalledTimes(1)
    expect(dialog()!.textContent).not.toContain('Copyright A')
    await click(button('pkg-a')!)
    expect(button('pkg-a')!.getAttribute('aria-expanded')).toBe('true')
    expect(dialog()!.textContent).toContain('Copyright A')
    await click(button('pkg-b')!)
    expect(dialog()!.textContent).toContain('Copyright B')
  })

  it('says when the list cannot be read, and tries again', async () => {
    m = await mount(<OpenSourceLicenses />, { fixtures: true })
    const read = vi.fn(async () => new Response('no', { status: 404 }))
    vi.stubGlobal('fetch', read)
    await click(button(tl.title)!)
    await settle(() => !!button(tl.retry), 'the failure')
    read.mockImplementation(async () => new Response(JSON.stringify(entries)))
    await click(button(tl.retry)!)
    await settle(() => !!button('pkg-a'), 'the list')
  })

  it('searches by package name and license, and an opened row stays open while it matches', async () => {
    m = await mount(<OpenSourceLicenses />, { fixtures: true })
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(entries)))
    await click(button(tl.title)!)
    await settle(() => !!button('pkg-a'), 'the list')
    const field = dialog()!.querySelector<HTMLInputElement>('input[type="search"]')!
    expect(field.getAttribute('aria-label')).toBe(tl.search)
    // A touch screen (the shims have no fine pointer) is not given the keyboard unasked.
    expect(document.activeElement).not.toBe(field)
    await click(button('pkg-b')!)
    await type(field, 'ISC')
    expect(button('pkg-a')).toBeUndefined()
    expect(button('pkg-b')!.getAttribute('aria-expanded')).toBe('true')
    await type(field, 'PKG-')
    expect(button('pkg-a')).toBeDefined()
    expect(button('pkg-b')!.getAttribute('aria-expanded')).toBe('true')
    await type(field, 'nothing like this')
    expect(dialog()!.querySelectorAll('li')).toHaveLength(0)
    expect(dialog()!.textContent).toContain(tl.noMatch)
  })
})
