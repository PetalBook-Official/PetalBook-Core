// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { tfb } from '@/i18n/feedback'
import { HOME_TENANT } from '@/lib/currentTenant'
import { click, installDomShims, mount, press, settle, type, type FxMounted } from '@/testing/harness'
import { hold, Reopen, reopen } from '@/testing/reopen'
import { FeedbackDialog } from './FeedbackDialog'

// What the feedback dialog keeps, and when it may be closed.

const acting = vi.hoisted(() => ({ current: '', places: [] as { id: string; name: string }[] }))
vi.mock('@/components/layout/TenantProvider', () => ({ useTenant: () => acting }))

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  acting.current = HOME_TENANT
  acting.places = [
    { id: '01ORGA', name: 'A' },
    { id: '01ORGB', name: 'B' },
  ]
})

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const form = () => document.querySelector<HTMLElement>('[data-slot="feedback-form"]')
const textarea = () => form()!.querySelector('textarea')!
const button = (label: string) => [...form()!.querySelectorAll('button')].find((b) => b.textContent === label)!
const sends = () => m!.requests.filter((r) => r.method === 'POST' && r.url === '/api/feedback')

async function open(delay?: (method: string, url: string) => number | Promise<unknown>) {
  m = await mount(<Reopen>{(close) => <FeedbackDialog open onOpenChange={(o) => !o && close()} />}</Reopen>, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: ['/'],
    delay,
  })
  await settle(() => form() !== null, 'the dialog')
}
const escape = async () => {
  await press(textarea(), 'Escape')
  await settle(() => form() === null, 'closed')
}
const again = async () => {
  await reopen()
  await settle(() => form() !== null, 'opened again')
}

describe('the feedback dialog', () => {
  it('keeps what was typed for the organization it was typed in, and no other', async () => {
    acting.current = '01ORGA'
    await open()
    await type(textarea(), 'For A alone.')
    await escape()
    acting.current = '01ORGB'
    await again()
    expect(textarea().value).toBe('')
    await escape()
    acting.current = '01ORGA'
    await again()
    expect(textarea().value).toBe('For A alone.')
  })

  it('does not close while it is sending, and closes as before after a failure', async () => {
    const held = hold('POST', /^\/api\/feedback$/)
    await open(held.delay)
    m!.fx.fail('POST', '/api/feedback', 500, { code: 'internal' }, { times: 1 })
    await type(textarea(), 'Once only.')
    await click(button(tfb.send))
    await press(textarea(), 'Escape')
    await click(document.querySelector('[data-slot="dialog-close"]'))
    expect(form()).not.toBeNull()
    expect(button(tfb.cancel).disabled).toBe(true)
    await held.release()
    await settle(() => !button(tfb.cancel).disabled, 'the failure')
    expect(sends()).toHaveLength(1)
    await escape()
  })
})
