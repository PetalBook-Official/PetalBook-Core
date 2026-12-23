// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { click, installDomShims, mount, press, settle, type, type FxMounted } from '@/testing/harness'
import { hold, Reopen, reopen } from '@/testing/reopen'
import { t } from '@/i18n'
import { NewLocalSpaceDialog } from './NewLocalSpaceDialog'

beforeAll(installDomShims)

let m: FxMounted | undefined
afterEach(async () => {
  vi.restoreAllMocks()
  await m?.unmount()
  m = undefined
})

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')
const button = (label: string) =>
  [...dialog()!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)!
const nameField = () => dialog()!.querySelector<HTMLInputElement>('input[autocomplete="off"]')!

describe('the dialog that makes a space on this device', () => {
  it('asks before closing over what was typed, keeps none of it, and does not close while making', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const held = hold('POST', /^\/api\/spaces/)
    m = await mount(
      <Reopen>
        {(close) => <NewLocalSpaceDialog open onOpenChange={(o) => !o && close()} onCreated={() => {}} />}
      </Reopen>,
      { signIn: true, delay: held.delay, fixtures: { mode: 'accounts' }, entries: ['/'] },
    )
    await settle(() => dialog() !== null, 'the dialog')
    const again = async () => {
      await settle(() => dialog() === null, 'closed')
      await reopen()
      await settle(() => dialog() !== null, 'opened again')
    }
    await press(nameField(), 'Escape')
    await again()
    expect(ask).not.toHaveBeenCalled()
    await type(nameField(), 'Plans')
    await press(nameField(), 'Escape')
    await click(button(t.spaces.cancel))
    expect(ask.mock.calls).toEqual([[t.spaces.discardNew], [t.spaces.discardNew]])
    expect(nameField().value).toBe('Plans')
    ask.mockReturnValue(true)
    await click(button(t.spaces.cancel))
    await again()
    expect(nameField().value).toBe('')
    ask.mockClear()
    await type(nameField(), 'Plans')
    await click(button(t.spaces.create))
    await press(nameField(), 'Escape')
    expect(dialog()).not.toBeNull()
    expect(button(t.spaces.cancel).disabled).toBe(true)
    expect(ask).not.toHaveBeenCalled()
  })
})
