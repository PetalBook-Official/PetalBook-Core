// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { githubProvider } from '@/api/fixtures/data/connections'
import { applyAvatar, keys } from '@/api/hooks'
import { UserMenu } from '@/components/layout/UserMenu'
import type { SessionInfo } from '@/api/types'
import { apiErrorText } from '@/i18n/apiErrors'
import { tp } from '@/i18n/people'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import SettingsRoute from './SettingsRoute'

// The picture section of the profile: upload with the checks before it goes, the server's refusals in its words, the
// GitHub picture only for someone who connected GitHub, and back to the initials. A new picture is everywhere at once.

beforeAll(() => {
  installDomShims()
  URL.createObjectURL = () => 'blob:preview'
  URL.revokeObjectURL = () => undefined
})
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const routes = (
  <Routes>
    <Route path="/settings/:section?" element={<SettingsRoute />} />
  </Routes>
)
const w = tp.picture
const section = () => document.querySelector<HTMLElement>('[data-slot="picture-actions"]')
const profile = () => document.querySelector<HTMLElement>('section[aria-labelledby="profile-heading"]')
const buttons = () => [...(section()?.querySelectorAll('button') ?? [])].map((b) => b.textContent?.trim() ?? '')
const button = (label: string) =>
  [...(section()?.querySelectorAll<HTMLElement>('button') ?? [])].find((b) => b.textContent?.includes(label))
const puts = () => m!.requests.filter((r) => r.method === 'PUT' && r.url === '/api/account/avatar')
const sessionAvatar = () => m!.qc.getQueryData<SessionInfo>(keys.session)?.user?.avatar

async function open(scene: (d: FixtureData) => void = () => undefined) {
  m = await mount(routes, {
    entries: ['/settings/profile'],
    signIn: true,
    fixtures: { mode: 'accounts', data: scene },
  })
  await settle(() => section() !== null, 'the picture section')
}
// Chooses a file in the picker, as the file chooser would hand it over.
async function choose(file: File) {
  const input = section()!.querySelector<HTMLInputElement>('input[type="file"]')!
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })))
}
const png = (size = 100, name = 'me.png', type = 'image/png') => new File([new Uint8Array(size)], name, { type })
const error = () => section()?.querySelector('[role="alert"]')?.textContent ?? ''

describe('the picture of the account', () => {
  it('starts with the initials: no remove button, and the picker takes PNG, JPEG, WebP and GIF', async () => {
    await open()
    expect(profile()!.querySelectorAll('[data-slot="avatar"]')).toHaveLength(1)
    expect(section()!.querySelector('[data-slot="picture-hint"]')!.textContent).toBe(w.hint)
    expect(buttons()).toEqual([w.choose])
    expect(section()!.querySelector('input[type="file"]')!.getAttribute('accept')).toBe(
      'image/png,image/jpeg,image/webp,image/gif',
    )
  })

  it('refuses a file over 1 MB and an SVG before sending anything, in the words of the server', async () => {
    await open()
    await choose(png((1 << 20) + 1))
    expect(error()).toBe(apiErrorText('image_too_large', { limit: '1 MB' }))
    await choose(new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'x.svg', { type: 'image/svg+xml' }))
    expect(error()).toBe(apiErrorText('image_type', {}))
    expect(section()!.querySelector('[data-slot="image-preview"]')).toBeNull()
    expect(puts()).toHaveLength(0)
  })

  it('previews the crop, uploads on "use", and the new picture is in the session, the account and the page at once', async () => {
    await open()
    await choose(png())
    const preview = section()!.querySelector<HTMLElement>('[data-slot="image-preview"] img')!
    expect(preview.className).toContain('rounded-full')
    expect(preview.className).toContain('object-cover')
    await click(button(w.useThis))
    await settle(() => puts().length === 1, 'the upload')
    await settle(() => sessionAvatar() !== undefined && 'url' in sessionAvatar()!, 'the session')
    expect(sessionAvatar()).toEqual({ url: expect.stringMatching(/^\/api\/avatars\/users\/.+\?v=1$/) })
    // The one avatar of the profile, in its header, is the new picture; there is no second one.
    await settle(() => profile()!.querySelector('img[data-slot="avatar"]') !== null, 'the page')
    expect(profile()!.querySelectorAll('[data-slot="avatar"]')).toHaveLength(1)
    expect(profile()!.querySelector('img[data-slot="avatar"]')!.getAttribute('src')).toMatch(/^\/api\/avatars\/users\//)
    expect(section()!.querySelector('[data-slot="avatar"]')).toBeNull()
    // The new address is not the old one: a second upload bumps the version.
    await choose(png(50, 'b.png'))
    await click(button(w.useThis))
    await settle(() => (sessionAvatar() as { url: string } | undefined)?.url.endsWith('v=2') === true, 'version 2')
  })

  it("shows the server's refusal in plain words and keeps the picture it had", async () => {
    await open()
    m!.fx.fail('PUT', '/api/account/avatar', 422, { code: 'image_invalid' })
    await choose(png())
    await click(button(w.useThis))
    await settle(() => error() !== '', 'the refusal')
    expect(error()).toBe(apiErrorText('image_invalid', {}))
    expect(sessionAvatar()).toEqual({ initials: expect.any(String), colour: expect.any(Number) })
  })

  it('goes back to the initials with Remove', async () => {
    await open((d) => void (d.auth.users[0].avatar = { url: '/api/avatars/users/x?v=3' }))
    expect(buttons()).toContain(w.remove)
    await click(button(w.remove))
    await settle(() => sessionAvatar() !== undefined && 'initials' in sessionAvatar()!, 'back to initials')
    await settle(() => !buttons().includes(w.remove), 'no Remove button')
    expect(m!.requests.some((r) => r.method === 'DELETE' && r.url === '/api/account/avatar')).toBe(true)
  })

  it('offers the GitHub picture only to a person who connected GitHub', async () => {
    await open((d) => githubProvider(d, 'app'))
    expect(button(w.github)).toBeUndefined()
    await m!.unmount()
    await open((d) => githubProvider(d, 'connected'))
    await settle(() => button(w.github) !== undefined, 'the GitHub button')
    await click(button(w.github))
    await settle(() => puts().length === 1, 'the request')
    expect(JSON.parse(puts()[0].body!)).toEqual({ from: { provider: 'github' } })
    await settle(() => sessionAvatar() !== undefined && 'url' in sessionAvatar()!, 'the picture')
  })

  it("shows the picture in the account menu, and the default's initials until there is one", async () => {
    m = await mount(<UserMenu />, { signIn: true, fixtures: { mode: 'accounts' } })
    await settle(() => document.querySelector('[data-slot="avatar"]') !== null, 'the menu')
    const face = () => document.querySelector<HTMLElement>('[data-slot="avatar"]')!
    expect(face().tagName).toBe('SPAN')
    expect(face().textContent).toBe('管理员'.slice(-2))
    await act(async () => applyAvatar(m!.qc, { url: '/api/avatars/users/x?v=1' }))
    await settle(() => face().tagName === 'IMG', 'the picture')
    expect(face().getAttribute('src')).toBe('/api/avatars/users/x?v=1')
    expect(face().getAttribute('alt')).toBe('')
  })
})
