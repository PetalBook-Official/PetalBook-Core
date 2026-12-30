// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Dashboard, DashboardItem, DashboardKind } from '@/api/types'
import { tc } from '@/i18n/console'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { Attention } from './Attention'

// A server that is later than this app may answer a kind of thing that it does not know.

beforeAll(installDomShims)

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const later = 'somethingLater' as DashboardKind
const unknown = (sample: DashboardItem['sample']): DashboardItem => ({ kind: later, count: 2, more: false, sample })

async function open(items: DashboardItem[], checked: DashboardKind[] = [later, 'syncFailed']) {
  const data = { scope: 'site', attention: { checked, items } } as unknown as Dashboard
  m = await mount(<Attention data={data} />, { signIn: true, fixtures: { mode: 'accounts' } })
  await settle(() => document.querySelector('[data-slot="home-attention"]') !== null, 'the card')
}
const card = (kind: string) => document.querySelector<HTMLElement>(`[data-kind="${kind}"]`)!

describe('an attention kind that is not known', () => {
  it('is a plain row with what the server says, and no link', async () => {
    await open([
      unknown([{ id: 'a', name: 'Acme handbook' }]),
      { kind: 'syncFailed', count: 1, more: false, sample: [{ id: 's', name: 'Team' }] },
    ])
    const row = card(later)
    expect(row.textContent).toContain(tc.dashboard.attention.other)
    expect(row.textContent).toContain('Acme handbook')
    expect(row.querySelector('a, button')).toBeNull()
    // The known ones are as ever, and come first.
    const kinds = [...document.querySelectorAll('[data-kind]')].map((e) => e.getAttribute('data-kind'))
    expect(kinds).toEqual(['syncFailed', later])
    await act(async () => card('syncFailed').querySelector('button')!.click())
    expect(card('syncFailed').textContent).toContain('Team')
  })

  it('has the neutral sentence alone when the server says nothing of it', async () => {
    await open([unknown([])])
    expect(card(later).textContent).toContain(tc.dashboard.attention.other)
    expect(card(later).textContent).not.toContain('undefined')
  })

  it('names a few, says how many more, and in which organization a single one is', async () => {
    const five = [1, 2, 3, 4, 5].map((i) => ({ id: `${i}`, name: `Space${i}` }))
    await open([{ ...unknown(five), count: 40 }])
    expect(card(later).textContent).toContain(`Space1 · Space2 · Space3 · ${tc.dashboard.attention.moreRows('37')}`)
    expect(card(later).textContent).not.toContain('Space4')
    await m!.unmount()
    await open([{ ...unknown([{ id: 'a', name: 'One', tenant: { id: 't', name: 'Acme' } }]), count: 1 }])
    expect(card(later).textContent).toContain(`One · ${tc.dashboard.attention.in('Acme')}`)
  })

  it.each([
    ['with known ones', [later, 'syncFailed']],
    ['alone', [later]],
  ])('is counted among what was checked, %s', async (_, checked) => {
    await open([], checked as DashboardKind[])
    await act(async () => document.querySelector<HTMLElement>('[data-slot="help-popover"]')!.click())
    await settle(() => document.querySelector('[data-slot="attention-checked"]') !== null, 'what was checked')
    const line = document.querySelector('[data-slot="attention-checked"]')!
    expect(line.textContent).toContain(tc.dashboard.attention.otherItems)
  })
})
