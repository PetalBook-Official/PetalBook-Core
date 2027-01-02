// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { useState } from 'react'
import { Route, Routes } from 'react-router'
import { useSpaces } from '@/api/hooks'
import { addPerson } from '@/api/fixtures/data/scenes'
import type { FixtureServer } from '@/api/fixtures/server'
import { TenantProvider } from '@/components/layout/TenantProvider'
import { tfl } from '@/i18n/filter'
import { tsh } from '@/i18n/sharing'
import { tps } from '@/i18n/pageSharing'
import { tp } from '@/i18n/people'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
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
  return s ? (
    <PageShareDialog
      open={open}
      onOpenChange={setOpen}
      space={s}
      page={PAGE}
      title="Plan"
      copy={() => ({
        space: s.id,
        page: PAGE,
        title: 'Plan',
        readMarkdown: () => '',
        unsaved: false,
        files: [],
        sheetPdf: false,
        onPrint: () => {},
      })}
    />
  ) : null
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
const find = () => document.querySelector<HTMLInputElement>('[role="dialog"] input')
const item = (kind: string, label: string) =>
  [...document.querySelectorAll(kind)].find((e) => e.textContent?.startsWith(label)) ?? null
const option = (label: string) => item('[role="dialog"] li label', label)?.querySelector('input') ?? null
const changes = () => m!.requests.filter((r) => r.method !== 'GET' && r.url.includes('/sharing'))
const rec = () => m!.fx.data.spaces[0].pageSharing![PAGE]
async function choose(who: string) {
  await click(document.querySelector('[data-slot="page-who"]'))
  await settle(() => !!document.querySelector('[role="menuitemradio"]'), 'the choices')
  await click([...document.querySelectorAll('[role="menuitemradio"]')].find((e) => e.textContent?.startsWith(who)))
}

const guestsEdit = (fx: FixtureServer) =>
  void (fx.data.admin.settings.find((x) => x.key === 'sharing.guestEdit')!.site.value = true)
async function chooseLevel(level: string) {
  await click(document.querySelector('[data-slot="page-what"]'))
  await settle(() => !!document.querySelector('[role="menuitemradio"]'), 'the levels')
  await click([...document.querySelectorAll('[role="menuitemradio"]')].find((e) => e.textContent?.startsWith(level)))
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

  it('says that an ended link of a page people may edit lets them edit again', async () => {
    await open('signedIn', Date.parse('2026-01-02T12:00:00Z'), (fx) => {
      fx.data.spaces[0].pageSharing![PAGE].access = 'edit'
    })
    await click(document.querySelector('[data-slot="page-ends"]'))
    await settle(() => !!document.querySelector('[role="menuitemradio"]'), 'the choices')
    await click([...document.querySelectorAll('[role="menuitemradio"]')].find((e) => e.textContent === tps.endsNever))
    await says(tps.ask.signedInEdit.text)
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

  it('offers editing to anyone only where the settings let it, and asks before', async () => {
    await open('anyone')
    expect(document.querySelector('[data-slot="page-what"]')!.textContent).toBe(tsh.canRead)
    expect(document.querySelector('[data-slot="page-what"]')!.closest('button')).toBeNull()
    await m!.unmount()
    await open('anyone', null, guestsEdit)
    await chooseLevel(tsh.canEdit)
    await says(tps.ask.anyoneEdit.text)
    expect(changes()).toHaveLength(0)
    await click(button(tps.ask.allow))
    await settle(() => rec().access === 'edit', 'saved')
    await says(tps.aboutEdit.anyone)
    await chooseLevel(tsh.canRead)
    await settle(() => rec().access === 'read', 'narrowed at once')
  })

  it('starts with reading when a page is opened to anyone', async () => {
    await open('signedIn', null, (fx) => {
      guestsEdit(fx)
      fx.data.spaces[0].pageSharing![PAGE].access = 'edit'
    })
    await choose(tps.who.anyone)
    await says(tps.ask.anyone.text)
    await click(button(tps.ask.anyone.confirm))
    await settle(() => rec().who === 'anyone', 'saved')
    expect(rec().access).toBe('read')
  })

  it('does not offer the public site for a page that anyone may edit', async () => {
    await open('anyone', null, (fx) => {
      guestsEdit(fx)
      const s = fx.data.spaces[0]
      s.pageSharing![PAGE].access = 'edit'
      s.publishing.section = { ...s.publishing.section, site: true, slug: 'handbook' }
    })
    await says(tps.aboutEdit.anyone)
    expect(document.querySelector('[data-return="page-site"]')).toBeNull()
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

  it('adds a person and an address on a step of its own, and says who is outside', async () => {
    await open('members', null, (fx) => addPerson(fx.data, 'mei', { name: 'Mei Lin', email: 'mei@example.org' }))
    await click(document.querySelector('[data-return="add"]'))
    await settle(() => !!find(), 'the field')
    await type(find()!, '@mei')
    await settle(() => !!option('Mei Lin'), 'the person')
    await click(option('Mei Lin'))
    await type(find()!, 'new@example.org')
    await settle(() => !!option('new@example.org'), 'the address')
    await click(option('new@example.org'))
    await says(tps.people.mailed)
    await click(button(tps.people.share))
    await says(tps.people.waiting)
    expect(rec().people).toMatchObject([{ access: 'read' }])
    expect(rec().invited).toMatchObject([{ email: 'new@example.org', access: 'read' }])
  })

  it('chooses several pasted addresses at once on that step', async () => {
    await open('members')
    await click(document.querySelector('[data-return="add"]'))
    await settle(() => !!find(), 'the field')
    const e = new Event('paste', { bubbles: true, cancelable: true })
    Object.assign(e, { clipboardData: { getData: () => 'a@example.org, b@example.org' } })
    await act(async () => void find()!.dispatchEvent(e))
    await says(tp.pasted(2))
    expect(find()!.value).toBe('')
    await click(button(tps.people.share))
    await says(tps.people.waiting)
    expect(
      rec()
        .invited!.map((x) => x.email)
        .sort(),
    ).toEqual(['a@example.org', 'b@example.org'])
  })

  it('changes at once what a person may do, and asks before their access is removed', async () => {
    let mei = ''
    await open('members', null, (fx) => {
      mei = addPerson(fx.data, 'mei', { name: 'Mei Lin', email: 'mei@example.org' }).id
      fx.data.spaces[0].pageSharing![PAGE].people = [{ user: mei, access: 'read', at: 0, by: '' }]
    })
    const menu = () => document.querySelector(`[data-return="${mei}"]`)
    await settle(() => !!menu(), 'the person')
    await click(menu())
    await settle(() => !!item('[role="menuitemradio"]', tsh.canEdit), 'the levels')
    await click(item('[role="menuitemradio"]', tsh.canEdit))
    await settle(() => rec().people![0].access === 'edit', 'the change')
    await settle(() => menu()?.getAttribute('aria-busy') !== 'true', 'the end of the change')
    await click(menu())
    await settle(() => !!item('[role="menuitem"]', tps.people.removeAsk), 'the removal')
    await click(item('[role="menuitem"]', tps.people.removeAsk))
    await says(tps.people.removeTitle('Mei Lin'))
    expect(rec().people).toHaveLength(1)
    await click(button(tps.people.remove))
    await settle(() => rec().people!.length === 0, 'the person gone')
  })

  it('shows a few of a hundred people, and finds one among all', async () => {
    await open('members', null, (fx) => {
      fx.data.spaces[0].pageSharing![PAGE].people = Array.from({ length: 100 }, (_, i) => ({
        user: addPerson(fx.data, `p${i}`, { name: `Person ${i}`, email: `p${i}@example.org` }).id,
        access: 'read' as const,
        at: 0,
        by: '',
      }))
    })
    await says(tps.people.showAll(100))
    expect(text()).not.toContain('Person 77')
    await click(button(tps.people.showAll(100)))
    await says('Person 77')
    const search = document.querySelector<HTMLInputElement>(`input[aria-label="${tps.people.search}"]`)!
    await type(search, 'person 77')
    await settle(() => !text().includes('Person 12'), 'the others left out')
    expect(text()).toContain('@p77')
  })
})

describe('the word filter in the Share dialog', () => {
  const notice = () => document.querySelector('[data-slot="refused-notice"]')

  // A page on the site whose latest version the filter refuses. The word is the mock's invented one.
  it('says a public page is not shown, and checks it again once mended', async () => {
    await open('anyone', null, (fx) => {
      const s = fx.data.spaces[0]
      s.publishing.section = { ...s.publishing.section, site: true, slug: 'handbook' }
      const p = s.pages.find((x) => x.id === PAGE)!
      p.meta.publish = true
      p.body = 'It says zzrefuse here.'
      s.publishing.order.push(PAGE)
    })
    await says(tfl.withheld.atPage('zzrefuse'))
    await click(button(tfl.withheld.checkAgain))
    await settle(() => notice() !== null, 'the refusal')
    expect(notice()!.querySelector('mark')!.textContent).toContain('zzrefuse')
    m!.fx.data.spaces[0].pages.find((x) => x.id === PAGE)!.body = 'Mended.'
    await click(button(tfl.withheld.checkAgain))
    await settle(() => !text().includes(tfl.withheld.atPage('zzrefuse')), 'shown again')
  })
})
