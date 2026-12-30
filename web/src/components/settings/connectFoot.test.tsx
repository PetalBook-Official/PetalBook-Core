// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import { adminOf } from '@/api/fixtures/data/scenes'
import { t } from '@/i18n'
import { tgd } from '@/i18n/guide'
import { tm } from '@/i18n/moves'
import { byText, click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import SettingsRoute from './SettingsRoute'

// The dialog that connects a repository: the button that sends the plain form stays in the foot, and the end of what
// scrolls fades out above it.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const slot = (name: string) => document.querySelector<HTMLElement>(`[data-slot="${name}"]`)
const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)

async function openOwn() {
  m = await mount(
    <Routes>
      <Route path="/settings/:section?" element={<SettingsRoute />} />
    </Routes>,
    {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (server) => {
        const space = (adminOf(server)('POST', '/api/spaces', { name: 'Wiki' }).body as { id: string }).id
        localStorage.setItem('pb.space', space)
        return ['/settings/sync']
      },
    },
  )
  await settle(() => button(tm.card.change) !== undefined, 'the way to change it')
  await click(button(tm.card.change))
  await settle(() => !!document.querySelector('[data-place="own"]'), 'the places')
  await click(document.querySelector<HTMLElement>('[data-place="own"]'))
  await settle(() => !!slot('change-own'), 'the form')
}

describe('the dialog that connects a repository', () => {
  it('keeps the button of the plain form in its foot, and only there', async () => {
    await openOwn()
    // The guide has its buttons with its steps.
    expect(slot('dialog-footer')).toBeNull()
    await click(byText('button', tgd.advanced))
    await settle(() => !!slot('dialog-footer')?.querySelector('button'), 'the foot')
    const send = slot('dialog-footer')!.querySelector('button')!
    expect(send.textContent).toBe(t.remote.connect)
    expect(send.type).toBe('submit')
    expect(send.form).toBe(slot('change-own')!.querySelector('form'))
    expect([...document.querySelectorAll('button[type="submit"]')]).toHaveLength(1)
    // Words only, as in every foot.
    expect(send.querySelector('svg')).toBeNull()
    await click(byText('button', tgd.useGuide))
    await settle(() => !slot('dialog-footer'), 'the guide again')
  })
  it('has the way back and the way to the other view on one row', async () => {
    await openOwn()
    const row = () => document.querySelector<HTMLElement>('[data-back]')!.parentElement!
    expect(row().textContent).toBe(`${tm.change.back}${tgd.advanced}`)
    await click(byText('button', tgd.advanced))
    await settle(() => row()?.textContent === `${tm.change.back}${tgd.useGuide}`, 'the plain form')
    expect(document.querySelectorAll('[data-back]')).toHaveLength(1)
  })
  it('brings what went wrong into view, which the button in the foot may be far from', async () => {
    await openOwn()
    await click(byText('button', tgd.advanced))
    await settle(() => !!slot('dialog-footer')?.querySelector('button'), 'the foot')
    const brought = vi.fn()
    Element.prototype.scrollIntoView = function (this: Element) {
      brought(this.getAttribute('aria-invalid'))
    }
    await click(slot('dialog-footer')!.querySelector('button'))
    await settle(() => brought.mock.calls.some(([invalid]) => invalid === 'true'), 'the field brought into view')
  })
  it('fades the end of what scrolls', async () => {
    await openOwn()
    expect(slot('dialog-body')!.className).toContain('to_bottom')
  })
})
