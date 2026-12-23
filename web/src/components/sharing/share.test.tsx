// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { Route, Routes } from 'react-router'
import { useSpaces } from '@/api/hooks'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { tsh } from '@/i18n/sharing'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { ShareDialog } from './ShareDialog'

// The Share dialog of a space, against the fixture server: only widening asks, a refused save puts the old choice back,
// and on a phone it is a sheet.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const ORG = '01TNSHARE1'

function Opened({ id }: { id: string }) {
  const space = useSpaces().data?.spaces.find((s) => s.id === id)
  const [open, setOpen] = useState(true)
  return space ? <ShareDialog open={open} onOpenChange={setOpen} space={space} /> : null
}

const dialog = () => document.querySelector<HTMLElement>('[data-slot="dialog-content"]')
const text = () => dialog()?.textContent ?? ''
const trigger = () => dialog()!.querySelector<HTMLButtonElement>('[data-slot="access-select"]')!
const shown = () => trigger().textContent?.trim()
const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
const button = (label: string) =>
  [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === label)
const puts = () => m!.requests.filter((r) => r.method === 'PUT' && r.url.endsWith('/sharing'))

async function choose(label: string) {
  await click(trigger())
  await settle(() => items().length > 0, 'the choices')
  await click(items().find((e) => e.textContent?.startsWith(label)))
}

async function open(access: 'none' | 'read' | 'edit' = 'none') {
  let id = ''
  m = await mount(
    <Routes>
      <Route path="/s/:space" element={<Opened id="01FSHARED1" />} />
    </Routes>,
    {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
        const d = fx.data
        d.admin.tenants.push({ ...d.admin.tenants[0], id: ORG, slug: 'acme', name: 'Acme', default: false })
        d.admin.members[ORG] = [
          {
            userId: d.auth.users.find((u) => u.username === MOCK_ADMIN.username)!.id,
            role: 'member',
            via: 'created',
            state: 'active',
            emergency: false,
            joined: '2026-11-01T00:00:00Z',
          },
        ]
        d.auth.currentTenant = ORG
        const made = fx.call('POST', '/api/spaces', { name: 'Team' }).body as { id: string }
        id = made.id
        const s = d.spaces.find((x) => x.info.id === id)!
        s.info.id = '01FSHARED1'
        s.tenant = ORG
        s.access = access
        return ['/s/01FSHARED1']
      },
    },
  )
  await settle(() => dialog()?.querySelector('[data-slot="access-select"]') !== null && dialog() !== null, 'the access')
}

describe('the Share dialog of a space', () => {
  it('asks before the access becomes wider, and Back keeps the old choice', async () => {
    await open()
    await choose(tsh.read('Acme'))
    await settle(() => text().includes(tsh.openText('Acme')), 'the question')
    expect(puts()).toHaveLength(0)
    await click(button(tsh.back))
    await settle(() => !text().includes(tsh.openText('Acme')), 'back')
    expect(shown()).toBe(tsh.none)
    await choose(tsh.edit('Acme'))
    await settle(() => text().includes(tsh.editText('Acme')), 'the question')
    await click(button(tsh.allow))
    await settle(() => puts().length === 1 && !text().includes(tsh.editText('Acme')), 'saved')
    await settle(() => shown() === tsh.edit('Acme'), 'the new choice')
  })

  it('narrows at once', async () => {
    await open('edit')
    await choose(tsh.read('Acme'))
    await settle(() => puts().length === 1, 'saved')
    await settle(() => shown() === tsh.read('Acme'), 'the new choice')
    expect(text()).not.toContain(tsh.openText('Acme'))
  })

  it('returns to the stored choice when the save is refused', async () => {
    await open('read')
    // A limit that came in between.
    m!.fx.data.admin.settings.find((s) => s.key === 'sharing.maxEdit')!.site.value = 'members'
    await choose(tsh.edit('Acme'))
    await settle(() => text().includes(tsh.editText('Acme')), 'the question')
    await click(button(tsh.allow))
    await settle(() => text().includes(tsh.saveFailed), 'the failure')
    expect(shown()).toBe(tsh.read('Acme'))
  })

  it('moves to the question with no motion for who asked for less', async () => {
    const played = vi.fn()
    Object.assign(Element.prototype, { animate: played })
    exitGhostSwitch.off = false
    const media = vi.spyOn(window, 'matchMedia').mockImplementation(
      (q: string) =>
        ({
          matches: q.includes('reduced-motion'),
          media: q,
          addEventListener() {},
          removeEventListener() {},
        }) as never,
    )
    try {
      await open()
      await choose(tsh.read('Acme'))
      await settle(() => text().includes(tsh.openText('Acme')), 'the question')
      expect(played).not.toHaveBeenCalled()
    } finally {
      exitGhostSwitch.off = true
      media.mockRestore()
      delete (Element.prototype as { animate?: unknown }).animate
    }
  })

  it('shows no level that does not exist yet, and is a sheet on a phone', async () => {
    await open()
    expect(dialog()!.getAttribute('data-sheet')).toBe('')
    await click(trigger())
    await settle(() => items().length > 0, 'the choices')
    expect(items().map((e) => e.textContent)).toEqual([tsh.none, tsh.read('Acme'), tsh.edit('Acme')])
    expect(trigger().className).toContain('touch-hit-y')
  })
})
