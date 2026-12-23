// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { useState } from 'react'
import { Route, Routes } from 'react-router'
import { useSpaces } from '@/api/hooks'
import { addPerson } from '@/api/fixtures/data/scenes'
import type { FixtureServer } from '@/api/fixtures/server'
import { TenantProvider } from '@/components/layout/TenantProvider'
import { tsh } from '@/i18n/sharing'
import { tps } from '@/i18n/pageSharing'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { PageShareDialog } from './PageShareDialog'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const PAGE = '01FPLAN001'
let space = ''

function Shared() {
  const [open, setOpen] = useState(true)
  const s = useSpaces().data?.spaces.find((x) => x.id === space)
  return s ? <PageShareDialog open={open} onOpenChange={setOpen} space={s} page={PAGE} title="Plan" /> : null
}

async function open(
  who: 'members' | 'signedIn' | 'anyone',
  ends: number | null = null,
  scene?: (fx: FixtureServer) => void,
) {
  m = await mount(
    <TenantProvider>
      <Routes>
        <Route path="/s/:space" element={<Shared />} />
      </Routes>
    </TenantProvider>,
    {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
        const s = fx.data.spaces[0]
        space = s.info.id
        s.pages.push({ id: PAGE, folder: '', file: 'Plan.md', meta: { title: 'Plan' }, body: '', updated: 0 })
        const link = who === 'members' ? null : { id: '01FLINK001', key: 'k3y', ends }
        ;(s.pageSharing ??= {})[PAGE] = { who, link, openers: [] }
        scene?.(fx)
        return [`/s/${space}`]
      },
    },
  )
  await settle(() => !!document.querySelector('[data-slot="page-who"]'), 'the access')
  return m
}

const text = () => document.body.textContent ?? ''
const says = (words: string) => settle(() => text().includes(words), words)
const button = (label: string) =>
  [...document.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === label,
  )
const changes = () => m!.requests.filter((r) => r.method !== 'GET' && r.url.includes('/sharing'))
const rec = () => m!.fx.data.spaces[0].pageSharing![PAGE]
async function choose(who: string) {
  await click(document.querySelector('[data-slot="page-who"]'))
  await settle(() => !!document.querySelector('[role="menuitemradio"]'), 'the choices')
  await click([...document.querySelectorAll('[role="menuitemradio"]')].find((e) => e.textContent?.startsWith(who)))
}

describe('the Share dialog of a page', () => {
  it('asks before more people can see the page, and not before fewer', async () => {
    await open('members')
    expect(text()).not.toContain(tsh.addPeople)
    await choose(tps.who.anyone)
    await says(tps.ask.anyone.text)
    expect(changes()).toHaveLength(0)
    await click(button(tps.ask.anyone.confirm))
    await settle(() => rec().who === 'anyone', 'saved')
    await says(tps.link)
    await choose(tps.who.members)
    await settle(() => rec().who === 'members', 'narrowed at once')
    expect(document.querySelector('[role="alertdialog"]')).toBeNull()
  })

  it('asks before the link is replaced', async () => {
    await open('signedIn')
    await says(tps.renew)
    await click(button(tps.renew))
    await says(tps.ask.renew.text(0))
    expect(changes()).toHaveLength(0)
    await click(button(tps.ask.renew.confirm))
    await settle(() => rec().link!.id !== '01FLINK001', 'another link')
  })

  it('says that a link has ended, and asks before it opens again', async () => {
    await open('anyone', Date.parse('2026-01-02T12:00:00Z'))
    await says(tps.endedOn('|').split('|')[0])
    // The same kind of field as the access above it: nothing native.
    expect(document.querySelector('[role="dialog"] select')).toBeNull()
    await click(document.querySelector('[data-slot="page-ends"]'))
    await settle(() => !!document.querySelector('[role="menuitemradio"]'), 'the choices')
    await click([...document.querySelectorAll('[role="menuitemradio"]')].find((e) => e.textContent === tps.endsNever))
    await says(tps.ask.revive.title)
    expect(changes()).toHaveLength(0)
    await click(button(tps.ask.revive.confirm))
    await settle(() => rec().link!.ends === null, 'open again')
  })

  it('asks before the page goes on the public site', async () => {
    await open('anyone', null, (fx) => {
      const s = fx.data.spaces[0]
      s.publishing.section = { ...s.publishing.section, site: true, slug: 'handbook' }
    })
    await says(tps.site)
    await click(document.querySelector('[role="switch"]'))
    await says(tps.ask.site.title)
    expect(changes()).toHaveLength(0)
  })

  it('lists who opened the page, asks before blocking and lets the block end', async () => {
    let user = ''
    await open('anyone', null, (fx) => {
      user = addPerson(fx.data, 'outsider', { name: 'Sam Ortiz' }).id
      fx.data.spaces[0].pageSharing![PAGE].openers.push({ user, at: Date.now(), link: '01FLINK001', blocked: false })
    })
    await says(tps.opened(1))
    await click(button(tps.opened(1)))
    await says('Sam Ortiz')
    await click(button(tps.blockNamed('Sam Ortiz')))
    await says(tps.blockAnyone)
    expect(rec().openers[0].blocked).toBe(false)
    await click(button(tps.block))
    await settle(() => rec().openers[0].blocked, 'blocked')
    await says(tps.blocked)
    await click(button(tps.unblockNamed('Sam Ortiz')))
    await settle(() => rec().openers.length === 0, 'unblocked')
  })

  it('shows a step a setting leaves out as not to be chosen', async () => {
    await open('members', null, (fx) => {
      fx.data.admin.settings.find((s) => s.key === 'sharing.maxOpen')!.site.value = 'signedIn'
    })
    await click(document.querySelector('[data-slot="page-who"]'))
    await settle(() => !!document.querySelector('[role="menuitemradio"]'), 'the choices')
    const anyone = [...document.querySelectorAll('[role="menuitemradio"]')].find((e) =>
      e.textContent?.startsWith(tps.who.anyone),
    )!
    expect(anyone.getAttribute('aria-disabled')).toBe('true')
    expect(anyone.textContent).toContain(tsh.notAllowedBySite)
  })
})
