// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { ReactNode } from 'react'
import { click, installDomShims, mount, press, settle, type, type FxMounted } from '@/testing/harness'
import { Reopen, reopen, hold } from '@/testing/reopen'
import { useSpaceId } from '@/api/hooks'
import { t } from '@/i18n'
import { SourcePresetsDialog } from './SourcePresetsDialog'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

// The page it is opened from is drawn once its space is known.
function InSpace({ children }: { children: ReactNode }) {
  return useSpaceId() ? children : null
}

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')
const field = () => dialog()!.querySelector('textarea')!
const button = (label: string) => [...dialog()!.querySelectorAll('button')].find((b) => b.textContent === label)
const again = async () => {
  await settle(() => dialog() === null, 'closed')
  await reopen()
  await settle(() => dialog() !== null, 'opened again')
}

async function open(presets: () => string[], delay?: (method: string, url: string) => number | Promise<unknown>) {
  m = await mount(
    <InSpace>
      <Reopen>{(close) => <SourcePresetsDialog presets={presets()} chosen onClose={close} />}</Reopen>
    </InSpace>,
    { signIn: true, fixtures: { mode: 'accounts' }, entries: ['/'], delay },
  )
  await settle(() => dialog() !== null, 'the dialog')
}

describe('the source presets dialog', () => {
  it('keeps nothing that was typed and undone, so what was saved meanwhile is shown', async () => {
    let presets = ['Book']
    await open(() => presets)
    await type(field(), 'Booklet')
    await type(field(), 'Book')
    await press(field(), 'Escape')
    presets = ['Film']
    await again()
    expect(field().value).toBe('Film')
  })

  it('does not close while it is saving', async () => {
    const held = hold('PUT', /source/)
    await open(() => ['Book'], held.delay)
    await type(field(), 'Talk')
    await click(button(t.icons.save))
    await settle(() => button(t.icons.cancel)!.disabled, 'on its way')
    await press(field(), 'Escape')
    expect(dialog()).not.toBeNull()
    await held.release()
    await settle(() => dialog() === null, 'closed once saved')
  })

  it('keeps what was typed when it is closed, and drops it on Cancel or once saved', async () => {
    let presets = ['Book']
    m = await mount(
      <InSpace>
        <Reopen>{(close) => <SourcePresetsDialog presets={presets} chosen onClose={close} />}</Reopen>
      </InSpace>,
      { signIn: true, fixtures: { mode: 'accounts' }, entries: ['/'] },
    )
    await settle(() => dialog() !== null, 'the dialog')
    await type(field(), 'Book\nTalk')
    await press(field(), 'Escape')
    // Saved by somebody else meanwhile: what the person typed still stands.
    presets = ['Film']
    await again()
    expect(field().value).toBe('Book\nTalk')
    await click(button(t.icons.cancel))
    await again()
    expect(field().value).toBe('Film')
    await type(field(), 'Paper')
    await click(button(t.icons.save))
    await again()
    expect(field().value).toBe('Film')
  })
})
