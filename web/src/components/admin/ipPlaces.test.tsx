// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import type { FixtureData } from '@/api/fixtures/data/model'
import type { IpPlacesInput, OnlineProvider } from '@/api/types'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tc } from '@/i18n/console'
import { apiErrorText } from '@/i18n/apiErrors'
import { tip } from '@/i18n/ipPlaces'
import { tsec } from '@/i18n/security'
import { placeParts } from '@/lib/ipPlace'
import { addTenant, asOrgAdmin, tenancyOn } from '@/testing/adminScene'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { saveBar, savePage } from '@/testing/settingsPage'
import { AdminGate } from './AdminGate'

// The places of addresses (docs/api.md, "Places of addresses"): in the log and the drawer, the details asked with a
// button, and the settings of both.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  toast.dismiss()
  await m?.unmount()
  m = undefined
})

const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
    </Routes>
  </SidebarProvider>
)
const q = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)
const text = () => document.body.textContent ?? ''
const button = (label: string, root: ParentNode = document) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)
const sent = (method: string, url: string) => m!.requests.filter((r) => r.method === method && r.url.startsWith(url))

async function open(path: string, scene: (d: FixtureData) => void, ready: () => boolean) {
  m = await mount(routes, { signIn: true, entries: [path], fixtures: { mode: 'accounts', data: (d) => scene(d) } })
  await settle(ready, path)
}

const row = (id: string, ip: string): FixtureData['admin']['audit'][number] => ({
  id,
  at: '2026-12-26T09:00:00Z',
  kind: 'login',
  category: 'signins',
  capacity: null,
  actor: null,
  user: null,
  username: '',
  ip,
  sensitive: false,
  detail: {},
})
const rows = (d: FixtureData) => {
  d.admin.audit = [row('ROWPUBLIC', '203.0.113.7'), row('ROWLITE', '198.51.100.20'), row('ROWPRIVATE', '192.168.1.20')]
}
const openRow = async (id: string) => {
  await click(q(`tr[data-audit="${id}"] button`))
  await settle(() => q('[data-slot="audit-drawer"]') !== null, 'the drawer')
}
const drawer = () => q('[data-slot="audit-drawer"]')!
const viewButton = () => button(tip.details.view, drawer())
const log = () => q('[data-slot="audit-rows"]')!

describe('the log', () => {
  it('shows the place of each address and the line its source asks for', async () => {
    await open('/admin/audit/audit', rows, () => q('[data-slot="audit-rows"]') !== null)
    expect(log().textContent).toContain('日本 东京 千代田')
    expect(log().textContent).toContain(tip.privateNetwork)
    expect(q('[data-slot="audit-log"] [data-slot="place-source"]')!.textContent).toBe('IP Geolocation by DB-IP')
  })

  it('keeps the country out of what is cut', async () => {
    expect(placeParts({ country: 'GB', region: 'Northern Ireland', city: 'Newtownabbey' }, 'en-US')).toEqual({
      head: 'Newtownabbey, Northern Ireland',
      country: 'United Kingdom',
    })
    expect(placeParts({ country: 'JP', region: '东京', city: '千代田' }, 'zh-CN')).toEqual({
      head: '日本 东京 千代田',
      country: '',
    })
  })

  it('shows neither, and no error, without a database', async () => {
    const none = (d: FixtureData) => {
      rows(d)
      d.admin.ipPlaces.database = null
    }
    await open('/admin/audit/audit', none, () => q('[data-slot="audit-rows"]') !== null)
    expect(log().querySelector('[data-slot="address-place"]')!.textContent).toBe('203.0.113.7')
    expect(q('[data-slot="place-source"]')).toBeNull()
    expect(q('[role="alert"]')).toBeNull()
  })
})

describe('the details of an address', () => {
  const on = (d: FixtureData) => {
    rows(d)
    d.admin.ipPlaces.settings.online.on = true
  }

  it('are asked only by the button, show only what came, and another row starts without them', async () => {
    await open('/admin/audit/audit', on, () => q('[data-slot="audit-rows"]') !== null)
    await openRow('ROWPUBLIC')
    expect(sent('POST', '/api/admin/audit/')).toEqual([])
    await click(viewButton())
    await settle(() => q('[data-slot="address-details"] dl') !== null, 'the answer')
    expect(drawer().textContent).toContain('Example Networks (AS64500)')
    expect(drawer().textContent).toContain('Example VPN')
    expect(viewButton()).toBeUndefined()

    await click(button(tsec.audit.drawer.onlyActor) ?? q('[data-slot="sheet-close"]'))
    await settle(() => q('[data-slot="audit-drawer"]') === null, 'closed')
    await openRow('ROWLITE')
    expect(q('[data-slot="address-details"] dl')).toBeNull()
    await click(viewButton())
    await settle(() => q('[data-slot="address-details"] dl') !== null, 'the lite answer')
    expect(drawer().textContent).not.toContain(tip.details.coordinates)
    expect(drawer().textContent).not.toContain(tip.details.hostname)
  })

  it('name the source and show its line', async () => {
    const cases: [OnlineProvider, string, string][] = [
      ['ip2location', 'IP2Location.io', 'uses IP2Location.io IP geolocation web service'],
      ['geolite', 'MaxMind GeoLite', 'This product includes GeoLite Data created by MaxMind'],
      ['ipdata', 'ipdata', 'IP data by ipdata'],
      ['custom', 'geo.example.net', 'Data by Example Networks'],
      ['custom', 'geo.example.net', ''],
    ]
    for (const [provider, name, line] of cases) {
      const scene = (d: FixtureData) => {
        on(d)
        const o = d.admin.ipPlaces.settings.online
        o.provider = provider
        o.address = 'https://geo.example.net/{ip}'
        o.credit = line.startsWith('Data by') ? line : ''
        for (const s of ['maxmind.licenseKey', 'ipdata.key']) d.admin.secrets.site[s] = { name: s, set: true }
        d.admin.ipPlaces.settings.maxmindAccount = '1'
      }
      await m?.unmount()
      localStorage.clear()
      await open('/admin/audit/audit', scene, () => q('[data-slot="audit-rows"]') !== null)
      await openRow('ROWPUBLIC')
      await click(viewButton())
      await settle(() => q('[data-slot="ip-answer"]') !== null, provider)
      expect(q('[data-slot="details-from"]')!.textContent).toContain(
        tip.details.from(name, '').replace(/[，,]\s*$/, ''),
      )
      if (line) expect(q('[data-slot="details-credit"]')!.textContent).toContain(line)
      else expect(q('[data-slot="details-credit"]')).toBeNull()
    }
  }, 30_000)

  it('say so when the source knows nothing', async () => {
    const scene = (d: FixtureData) => {
      on(d)
      d.admin.audit = [row('ROWNOTHING', '192.0.2.10')]
    }
    await open('/admin/audit/audit', scene, () => q('[data-slot="audit-rows"]') !== null)
    await openRow('ROWNOTHING')
    await click(viewButton())
    await settle(() => q('[data-slot="ip-answer"]') !== null, 'the answer')
    expect(q('[data-slot="ip-answer"] dl')).toBeNull()
    expect(drawer().textContent).toContain(tip.details.nothing)
  })

  it('have no button for a private address', async () => {
    await open('/admin/audit/audit', on, () => q('[data-slot="audit-rows"]') !== null)
    await openRow('ROWPRIVATE')
    expect(viewButton()).toBeUndefined()
  })

  it('have no button for an organization’s administrator', async () => {
    const org = (d: FixtureData) => {
      on(d)
      tenancyOn(d)
      asOrgAdmin(d, addTenant(d, 'acme', 'Acme'))
    }
    await open('/admin/audit/audit', org, () => q('[data-slot="audit-rows"]') !== null)
    await openRow('ROWPUBLIC')
    expect(viewButton()).toBeUndefined()
  })

  it('say why when the provider did not answer, and can be tried again', async () => {
    await open('/admin/audit/audit', on, () => q('[data-slot="audit-rows"]') !== null)
    m!.fx.fail('POST', '/api/admin/audit/:id/ip-details', 409, { code: 'ip_details_token' })
    await openRow('ROWPUBLIC')
    await click(viewButton())
    await settle(() => q('[data-slot="address-details"] [role="alert"]') !== null, 'the error')
    expect(q('[data-slot="address-details"] a')!.getAttribute('href')).toBe('/admin/audit/places')
    expect(viewButton()).toBeDefined()
  })
})

describe('the settings of the places', () => {
  const panel = () => q('[data-slot="ip-places"]')!
  const select = () => q<HTMLSelectElement>('[data-slot="ip-places"] select')!
  const field = (name: string) => q<HTMLInputElement>(`[data-slot="ip-places"] input[name="${name}"]`)
  const ready = () => q('[data-slot="ip-places"] select') !== null

  it('is a second tab of the audit log for the site, and not for an organization', async () => {
    await open(
      '/admin/audit/audit',
      () => {},
      () => text().includes(tc.tabs.audit.places),
    )
    await m!.unmount()
    await open(
      '/admin/audit/audit',
      (d) => {
        tenancyOn(d)
        asOrgAdmin(d, addTenant(d, 'acme', 'Acme'))
      },
      () => q('[data-slot="audit-log"]') !== null,
    )
    expect(text()).not.toContain(tc.tabs.audit.places)
  })

  const database = () => select()
  const provider = () => q<HTMLSelectElement>('[data-slot="ip-places"] select[name="provider"]')!
  const puts = () => sent('PUT', '/api/admin/')
  const bodyOf = (i = 0) => JSON.parse(String(puts()[i].body)) as IpPlacesInput
  const set = (d: FixtureData, name: string) => {
    d.admin.secrets.site[name] = { name, set: true }
  }
  const custom = (d: FixtureData) => {
    d.admin.ipPlaces.settings.online.provider = 'custom'
    d.admin.ipPlaces.settings.online.address = 'https://geo.example.net/v1/{ip}'
    d.admin.ipPlaces.settings.online.header = 'X-Api-Key'
    set(d, 'ipPlaces.onlineSecret')
  }

  it('shows what each source needs and nothing else', async () => {
    await open('/admin/audit/places', () => {}, ready)
    const need: [string, string[]][] = [
      ['ipinfo', ['ipinfo']],
      ['geolite', ['maxmindAccount', 'maxmind']],
      ['geoip-city', ['maxmindAccount', 'maxmind']],
      ['geoip-insights', ['maxmindAccount', 'maxmind']],
      ['ip2location', ['ip2location']],
      ['ipregistry', ['ipregistry']],
      ['ipgeolocation', ['ipgeolocation']],
      ['ipdata', ['ipdata']],
      ['custom', ['onlineAddress', 'onlineSent', 'onlineCredit']],
    ]
    for (const [p, names] of need) {
      await type(provider(), p)
      const there = [...panel().querySelectorAll<HTMLInputElement>('input[name], select[name]')]
        .map((e) => e.name)
        .filter((n) => n !== 'databaseSource' && n !== 'provider')
      expect(there, p).toEqual(names)
      expect(panel().textContent).toContain(tip.panel.providerHelp[p as 'ipdata'])
    }
  })

  it('saves in one request, with only the secrets that were typed for the chosen sources', async () => {
    await open('/admin/audit/places', () => {}, ready)
    await type(provider(), 'ipdata')
    await type(field('ipdata')!, 'left-behind')
    await type(provider(), 'ipregistry')
    await type(field('ipregistry')!, 'key-1')
    await type(database(), 'maxmind-city')
    await type(field('maxmindAccount')!, '123456')
    await type(field('maxmind')!, 'key-2')
    await savePage()
    expect(puts().map((r) => r.url)).toEqual(['/api/admin/ip-places'])
    expect(bodyOf().secrets).toEqual({ maxmind: 'key-2', ipregistry: 'key-1' })
    expect(bodyOf().settings!.maxmindAccount).toBe('123456')
    expect(saveBar()).toBeNull()
    expect(field('maxmind')).toBeNull()
    expect(panel().textContent).toContain(tip.panel.set)
    expect(panel().innerHTML).not.toMatch(/key-[12]/)
    // What was typed for another source is still in the draft.
    await type(provider(), 'ipdata')
    expect(field('ipdata')!.value).toBe('left-behind')
  })

  it('sends the saved values of a source that is not chosen', async () => {
    await open('/admin/audit/places', () => {}, ready)
    await type(provider(), 'custom')
    await type(field('onlineAddress')!, 'half')
    await type(provider(), 'ipinfo')
    await click(q('[data-setting-id="ipPlaces:online.on"] [role="switch"]'))
    await savePage()
    expect(bodyOf().settings!.online.address).toBe('')
    expect(saveBar()).toBeNull()
  })

  it('switches the place in the sign-in mail, which goes with the database', async () => {
    await open('/admin/audit/places', () => {}, ready)
    const mail = () => q('[data-setting-id="ipPlaces:mail"] [role="switch"]')
    expect(mail()!.getAttribute('aria-checked')).toBe('true')
    await click(mail())
    await savePage()
    expect(bodyOf().settings!.mail).toBe(false)
    expect(bodyOf().settings!.database.source).toBe('dbip-city')
    expect(saveBar()).toBeNull()
    expect(mail()!.getAttribute('aria-checked')).toBe('false')
    await type(database(), 'off')
    await settle(() => mail() === null, 'no switch without a database')
  })

  it('has no switch for the mail with a server that does not know it, and saves the rest', async () => {
    await open('/admin/audit/places', (d) => delete d.admin.ipPlaces.settings.mail, ready)
    expect(q('[data-setting-id="ipPlaces:mail"]')).toBeNull()
    await click(q('[data-setting-id="ipPlaces:database.automatic"] [role="switch"]'))
    await savePage()
    expect('mail' in bodyOf().settings!).toBe(false)
    expect(saveBar()).toBeNull()
  })

  it('has the field of a key that both use once', async () => {
    await open('/admin/audit/places', () => {}, ready)
    await type(database(), 'maxmind-city')
    await type(provider(), 'geolite')
    expect(panel().querySelectorAll('input[name="maxmind"]').length).toBe(1)
    expect(panel().textContent).toContain(tip.panel.maxmindShared)
    await type(database(), 'ipinfo-lite')
    await type(provider(), 'ipinfo')
    expect(panel().querySelectorAll('input[name="ipinfo"]').length).toBe(1)
    expect(panel().textContent).toContain(tip.panel.tokenShared)
  })

  it('says a refusal under the field it names', async () => {
    await open('/admin/audit/places', () => {}, ready)
    await type(provider(), 'ipregistry')
    await click(q('[data-setting-id="ipPlaces:online.on"] [role="switch"]'))
    await savePage()
    const at = q('[data-setting-id="ipPlaces:secrets.ipregistry"]')!
    expect(at.textContent).toContain(apiErrorText('ip_places_key_required', {}))
    expect(saveBar()).not.toBeNull()
  })

  it('asks for the secret again with another address, and nothing with the old one', async () => {
    await open('/admin/audit/places', custom, ready)
    expect(field('custom')).toBeNull()
    await type(field('onlineAddress')!, 'https://other.example.net/{ip}')
    expect(field('custom')!.value).toBe('')
    expect(panel().textContent).toContain(tip.panel.secretAgain)
    await savePage()
    expect(puts()).toEqual([])
    expect(q('[data-setting-id="ipPlaces:secrets.custom"]')!.textContent).toContain(tip.panel.secretAgain)
    await type(field('onlineAddress')!, 'https://geo.example.net/v1/{ip}')
    await settle(() => field('custom') === null, 'not asked')
    expect(saveBar()).toBeNull()
    await type(field('onlineAddress')!, 'https://other.example.net/{ip}')
    await click(button(tip.panel.clear, panel()))
    await savePage()
    expect(bodyOf().secrets).toEqual({ custom: null })
    expect(saveBar()).toBeNull()
  })

  it('takes the paths of the fields from a dialog, and nothing when it is only closed', async () => {
    await open('/admin/audit/places', custom, ready)
    const summary = () => q('[data-slot="fields-summary"]')!.textContent
    const edit = () => button(tip.panel.edit, panel())!
    const dialog = () => q('[data-slot="ip-field-paths"]')
    const input = (name: string) => dialog()!.querySelector<HTMLInputElement>(`input[name="${name}"]`)!
    expect(summary()).toBe(tip.panel.fieldsAuto)
    await click(edit())
    await settle(() => dialog() !== null, 'the dialog')
    await type(input('country'), 'geo.cc')
    await click(button(tip.panel.cancel))
    await settle(() => dialog() === null, 'closed')
    expect(summary()).toBe(tip.panel.fieldsAuto)
    expect(saveBar()).toBeNull()
    await click(edit())
    await settle(() => dialog() !== null, 'the dialog again')
    expect(input('country').value).toBe('')
    await type(input('country'), 'geo.cc')
    await type(input('vpn'), 'risk.vpn')
    await click(button(tip.panel.apply))
    await settle(() => dialog() === null, 'applied')
    expect(summary()).toBe(tip.panel.fieldsSet(2))
    await savePage()
    expect(bodyOf().settings!.online.fields).toEqual({ country: 'geo.cc', vpn: 'risk.vpn' })
  })

  it('keeps a field that is not to be looked for until it is edited', async () => {
    const none = (d: FixtureData) => {
      custom(d)
      d.admin.ipPlaces.settings.online.fields = { mobile: '', country: 'geo.cc' }
    }
    await open('/admin/audit/places', none, ready)
    const summary = () => q('[data-slot="fields-summary"]')!.textContent
    const dialog = () => q('[data-slot="ip-field-paths"]')
    const input = (name: string) => dialog()!.querySelector<HTMLInputElement>(`input[name="${name}"]`)!
    const edit = async (change: () => Promise<unknown>) => {
      await click(button(tip.panel.edit, panel())!)
      await settle(() => dialog() !== null, 'the dialog')
      await change()
      await click(button(tip.panel.apply))
      await settle(() => dialog() === null, 'applied')
    }
    expect(summary()).toBe(tip.panel.fieldsSet(2))
    await edit(async () => {
      expect(input('mobile').placeholder).toBe(tip.panel.fieldOff)
      expect(input('vpn').placeholder).toBe('')
    })
    expect(summary()).toBe(tip.panel.fieldsSet(2))
    expect(saveBar()).toBeNull()
    // Emptied, a field is found automatically again; blanks are no path.
    await edit(async () => {
      await type(input('country'), '')
      await type(input('vpn'), '  ')
    })
    expect(summary()).toBe(tip.panel.fieldsSet(1))
    await savePage()
    expect(bodyOf().settings!.online.fields).toEqual({ mobile: '' })
    await edit(async () => {
      await type(input('mobile'), 'x')
      await type(input('mobile'), '')
      expect(input('mobile').placeholder).toBe('')
    })
    expect(summary()).toBe(tip.panel.fieldsAuto)
  })

  it('tests the draft, and takes the result away when the draft changes', async () => {
    await open('/admin/audit/places', () => {}, ready)
    await type(provider(), 'ipregistry')
    await type(field('ipregistry')!, 'key-1')
    await click(button(tip.panel.test, panel()))
    await settle(() => q('[data-slot="test-result"]') !== null, 'the result')
    const [req] = sent('POST', '/api/admin/ip-places/test')
    expect((JSON.parse(String(req.body)) as IpPlacesInput).secrets).toEqual({ ipregistry: 'key-1' })
    expect(q('[data-slot="test-result"]')!.textContent).toContain(tip.panel.testOk)
    expect(q('[data-slot="test-result"]')!.textContent).toContain('IP data by Ipregistry')
    expect(panel().textContent).not.toContain('key-1')
    expect(puts()).toEqual([])
    await type(field('ipregistry')!, 'wrong')
    await settle(() => q('[data-slot="test-result"]') === null, 'taken away')
    await click(button(tip.panel.test, panel()))
    await settle(() => q('[data-slot="test-result"] [role="alert"]') !== null, 'the failure')
    expect(q('[data-slot="test-result"]')!.textContent).toContain(tip.panel.testFailedStatus(401))
  })

  it('shows everything a custom source answered', async () => {
    await open('/admin/audit/places', custom, ready)
    await click(button(tip.panel.test, panel()))
    await settle(() => q('[data-slot="whole-answer"]') !== null, 'the answer')
    expect(q('[data-slot="whole-answer"]')!.textContent).toContain('risk.vpn')
    expect(q('[data-slot="test-result"]')!.textContent).toContain('geo.example.net')
  })

  it('says a refusal without a field at the foot', async () => {
    await open('/admin/audit/places', () => {}, ready)
    m!.fx.fail('PUT', '/api/admin/ip-places', 500, { code: 'internal' })
    await type(database(), 'off')
    await savePage()
    expect(q('[data-setting-id="ipPlaces:other"]')!.textContent).toContain(tip.panel.saveFailed)
    expect(saveBar()).not.toBeNull()
  })

  it('shows an update until it is done, and an update that failed', async () => {
    await open('/admin/audit/places', () => {}, ready)
    // Its words are followed by what a screen reader hears while it waits.
    const update = () => q<HTMLButtonElement>('[data-slot="places-database"] button')!
    await click(update())
    await settle(() => update().getAttribute('aria-busy') === 'true', 'busy')
    await settle(() => update().getAttribute('aria-busy') !== 'true', 'done')
    await settle(() => text().includes(tip.panel.updated), 'the message')

    m!.fx.data.admin.ipPlaces.updateError = 'refused'
    await click(update())
    await settle(() => panel().textContent!.includes(tip.panel.errors.refused), 'the failure')
  }, 15_000)
})
