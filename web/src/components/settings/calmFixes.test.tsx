// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { BoxRowsSkeleton } from '@/components/skeletons'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import { githubApp, githubInstallations, githubProvider } from '@/api/fixtures/data/connections'
import type { FixtureServer } from '@/api/fixtures/server'
import { t } from '@/i18n'
import { tbl } from '@/i18n/blocking'
import { tcl } from '@/i18n/clients'
import { tg } from '@/i18n/github'
import { tm } from '@/i18n/mail'
import { tp } from '@/i18n/publish'
import { tt } from '@/i18n/templates'
import {
  openLines,
  click,
  installDomShims,
  mount,
  settle,
  type,
  type FxMounted,
  type MountOptions,
  openHelp,
} from '@/testing/harness'
import SettingsRoute from './SettingsRoute'

// What the pages of settings keep: hidden fields are no change, an error and a reason belong to their field, what is
// typed during a save stays, and each thing stands in one place.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  toast.dismiss()
  await m?.unmount()
  m = undefined
})

type Data = FixtureServer['data']
const routes = (
  <Routes>
    <Route path="/settings/:section?" element={<SettingsRoute />} />
  </Routes>
)
const open = async (
  section: string,
  ready: string,
  data?: (d: Data) => void,
  more: Partial<MountOptions> & { single?: boolean } = {},
) => {
  const { single, ...options } = more
  m = await mount(routes, {
    entries: [`/settings/${section}`],
    signIn: !single,
    fixtures: { mode: single ? 'single' : 'accounts', ...(data ? { data } : {}) },
    ...options,
  })
  await settle(() => dialog()?.querySelector(ready) != null, ready)
}
const dialog = () => document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')!
const el = <T extends HTMLElement = HTMLInputElement>(selector: string) => dialog().querySelector<T>(selector)
const button = (label: string, root: ParentNode = document) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)
const puts = () => m!.requests.filter((r) => r.method === 'PUT' && r.url.endsWith('/publishing'))
const described = (e: Element) =>
  (e.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => (id ? (document.getElementById(id)?.textContent ?? '') : ''))
    .join(' ')
const a = tp.panel
const td = tcl.devices

describe('publishing', () => {
  const published = (d: Data) => {
    const s = d.spaces[0]
    s.publishing.section = { ...s.publishing.section, site: true, slug: 'handbook' }
  }

  it('counts no hidden field as a change when both ways are and were off', async () => {
    await open('publishing', '#publishing-site')
    await click(el('#publishing-site'))
    await type(el('#publishing-slug')!, 'Bad Name')
    await click(el('#publishing-site'))
    expect(button(a.save, dialog())).toBeUndefined()
  })

  it('turns a space off without checking the fields that are put away, and keeps their saved values', async () => {
    await open('publishing', '#publishing-slug', published)
    await type(el('#publishing-slug')!, 'Bad Name')
    await click(el('#publishing-site'))
    await click(button(a.save, dialog()))
    await settle(() => puts().length === 1, 'the save')
    expect(JSON.parse(puts()[0].body!)).toMatchObject({ site: false, slug: 'handbook', githubPages: null })
  })

  it('clears the error when a switch changes', async () => {
    await open('publishing', '#publishing-site')
    for (const other of ['#publishing-site', '#publishing-github']) {
      await click(el('#publishing-site'))
      await click(button(a.save, dialog()))
      expect(dialog().textContent).toContain(a.slugRequired)
      await click(el(other))
      expect(el('#publishing-slug') && dialog().textContent!.includes(a.slugRequired)).toBeFalsy()
      if (other === '#publishing-github') {
        await click(el(other))
        await click(el('#publishing-site'))
      }
    }
  })

  it('lists the marked pages to who only reads, also while publishing is off', async () => {
    await open('publishing', '#publishing-site', (d) => {
      const s = d.spaces[0]
      s.pages = [
        {
          id: '01PAGEAAAA',
          folder: '',
          file: 'Marked.md',
          meta: { id: '01PAGEAAAA', title: 'Marked', publish: true },
          body: 'x',
          updated: Date.now(),
        },
      ] as typeof s.pages
      s.publishing.order = ['01PAGEAAAA']
      s.info.role = 'viewer'
      s.info.permissions = ['read']
    })
    await settle(() => dialog().textContent!.includes('Marked'), 'the list')
  })

  it('puts the keyboard on the switch after a save that draws the form anew', async () => {
    await open('publishing', '#publishing-title-field', published)
    await type(el('#publishing-title-field')!, 'Team')
    const save = button(a.save, dialog())!
    await act(async () => save.focus())
    await click(save)
    await settle(() => puts().length === 1, 'the save')
    await settle(() => button(a.save, dialog()) === undefined, 'saved')
    await settle(() => document.activeElement === el('[role="switch"]'), 'the focus')
  })
})

describe('the name and the inbox', () => {
  it('ties why a field is read only to the field', async () => {
    await open('general', '[aria-labelledby="inbox-title"]', undefined, { single: true })
    // Nothing to press: the value, and why it cannot be changed under it.
    for (const [row, why] of [
      ['space-name-title', t.general.nameReadOnly],
      ['inbox-title', t.inboxSetting.readOnly],
    ]) {
      const section = el<HTMLElement>(`[aria-labelledby="${row}"]`)!
      expect(section.textContent).toContain(why)
      expect(section.querySelector('[data-spot-opens]')).toBeNull()
    }
  })

  const opened = async (options: Partial<MountOptions> = {}) => {
    await open('general', '[aria-labelledby="inbox-title"] [data-spot-opens]', undefined, options)
    await openLines(dialog())
  }

  it('ties an error to the field', async () => {
    await opened()
    await type(el('#space-name')!, ' ')
    await click(button(t.spaces.save, el<HTMLElement>('#space-name')!.closest('form')!))
    expect(el('#space-name')!.getAttribute('aria-invalid')).toBe('true')
    expect(described(el('#space-name')!)).toContain(t.spaces.nameInvalid)
  })

  it.each([
    ['#space-name', 'Renamed', 'Typed meanwhile', t.spaces.save],
    ['#inbox-folder', 'Notes', 'Typed/meanwhile', t.inboxSetting.save],
  ])('keeps what is typed into %s while it is saved', async (field, first, then, save) => {
    let done = () => {}
    const held = new Promise<void>((resolve) => (done = resolve))
    await opened({ delay: (method) => (method === 'PATCH' ? held : 0) })
    await type(el(field)!, first)
    await click(button(save, el<HTMLElement>(field)!.closest('form')!))
    await type(el(field)!, then)
    await act(async () => done())
    await settle(() => toast.getToasts().length > 0, 'saved')
    expect(el(field)!.value).toBe(then)
  })
})

describe('automatic cleanup', () => {
  it('keeps what is typed into the days while they are saved', async () => {
    let done = () => {}
    const held = new Promise<void>((resolve) => (done = resolve))
    const on = (d: Data) => void (d.spaces[0].autoCleanup.rule.enabled = true)
    await open('general', '#auto-cleanup-days', on, { delay: (method) => (method === 'PUT' ? held : 0) })
    const field = () => el('#auto-cleanup-days')!
    await type(field(), '31')
    await click(button(t.general.auto.save, field().closest('form')!))
    await type(field(), '45')
    await act(async () => done())
    await settle(() => toast.getToasts().length > 0, 'saved')
    await new Promise((r) => setTimeout(r, 50))
    expect(field().value).toBe('45')
    expect(button(t.general.auto.save, field().closest('form')!)).toBeDefined()
  })

  it('shows no Save while the days are those the field started from', async () => {
    await open('general', '#auto-cleanup-days', (d) => {
      const c = d.spaces[0].autoCleanup
      c.days = 400
      c.rule.enabled = true
    })
    expect(el('#auto-cleanup-days')!.value).toBe('400')
    expect(button(t.general.auto.save, dialog())).toBeUndefined()
  })
})

describe('connected accounts', () => {
  const app =
    (state: 'connected' | 'none', installs: boolean) =>
    (d: Data): void => {
      githubProvider(d, state === 'connected' ? 'connected' : 'app')
      githubApp(d)
      if (installs) githubInstallations(d)
    }
  const installs = () =>
    [...document.querySelectorAll<HTMLButtonElement>('button')].filter(
      (b) => b.textContent?.trim() === tg.installs.install,
    )
  const ids = () => [...document.querySelectorAll('[id^="github-installs"]')].map((e) => e.id)

  it('puts an account and its installations in one block', async () => {
    await open('connections', '[data-provider="github"]', app('connected', true))
    await settle(() => el('[data-installation="5101"]') !== null, 'the installation')
    const block = el<HTMLElement>('[data-provider="github"]')!
    expect(block.querySelector('[data-installation="5101"]')).not.toBeNull()
    expect(installs()).toHaveLength(1)
    expect(block.contains(installs()[0])).toBe(true)
    expect(dialog().querySelectorAll('select')).toHaveLength(0)
    expect(dialog().textContent).not.toContain(tg.installs.titleMine)
  })

  it.each([true, false])('has the installations on the page or in the dialog, never both (%s)', async (has) => {
    await open('connections', '[data-provider="github"] [data-connect]', app('none', has))
    if (has) await settle(() => el('[data-installation="5101"]') !== null, 'the installation')
    await click(el('[data-provider="github"] [data-connect]'))
    await settle(() => document.querySelector('[data-connecting="github"]') !== null, 'the dialog')
    await settle(() => installs().length > 0, 'the install button')
    expect(document.querySelectorAll('[data-installation="5101"]')).toHaveLength(has ? 1 : 0)
    expect(installs()).toHaveLength(1)
    expect(new Set(ids()).size).toBe(ids().length)
  })
})

describe('installations', () => {
  const on =
    (change?: (d: Data) => void) =>
    (d: Data): void => {
      githubProvider(d, 'connected')
      githubApp(d)
      githubInstallations(d)
      change?.(d)
    }

  it('names the provider of one that stands in another block', async () => {
    await open('connections', '[data-provider="github"]', on())
    await settle(() => el('[data-installation="5101"]') !== null, 'the installation')
    // Its own block's are not named.
    expect(el('[data-installation="5101"]')!.textContent).not.toContain('Orphan')
    await m!.unmount()
    m = undefined

    await open(
      'connections',
      '[data-provider="github"]',
      on((d) => {
        const c = d.area.connections
        c.installations[0] = { ...c.installations[0], provider: 'github-orphan' }
      }),
    )
    await settle(() => el('[data-installation="5101"]') !== null, 'the orphan')
    expect(el('[data-installation="5101"]')!.closest('[data-provider="github"]')).not.toBeNull()
    expect(el('[data-installation="5101"]')!.textContent).toContain('github-orphan')
  })

  it('keeps them within reach when no block is for installations', async () => {
    await open(
      'connections',
      '[data-provider]',
      on((d) => {
        for (const p of d.area.connections.providers) p.capabilities.installations = false
        d.area.connections.providers.push({
          ...d.area.connections.providers[0],
          id: 'gitlab-acme',
          type: 'gitlab',
          name: 'Acme GitLab',
          app: null,
        })
      }),
    )
    await settle(() => el('[data-installation="5101"]') !== null, 'the installation')
    expect(document.querySelectorAll('[data-installation="5101"]')).toHaveLength(1)
  })

  it('says what an installation is for above the button in the dialog', async () => {
    await open('connections', '[data-provider="github"] [data-connect]', (d) => {
      githubProvider(d, 'app')
      githubApp(d)
    })
    await click(el('[data-provider="github"] [data-connect]'))
    await settle(
      () => document.querySelector('[data-connecting="github"]')?.textContent?.includes(tg.installs.introMine) ?? false,
      'the sentence',
    )
  })
})

describe('signed-in devices', () => {
  it('gives the exact times where signing one out is confirmed', async () => {
    await open('security', '[data-slot="devices"] [data-spot-opens]')
    await openLines(el<HTMLElement>('[data-slot="devices"]')!)
    const end = () =>
      [...el<HTMLElement>('[data-slot="devices"]')!.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === td.end,
      )
    await settle(() => end() !== undefined, 'the list')
    await click(end()!)
    await settle(() => document.querySelector('[data-slot="alert-dialog-description"]') !== null, 'the dialog')
    const said = document.querySelector('[data-slot="alert-dialog-description"]')!.textContent!
    expect(said).toContain(`${td.signedIn} `)
    expect(said).toMatch(/\d{1,2}:\d{2}.*\d{1,2}:\d{2}/)
  })
})

describe('what stays said', () => {
  it('says in the "?" of the addresses, and where one is added, what a verified address does', async () => {
    await open('profile', '#emails-heading', (d) => {
      d.auth.forgot = true
    })
    await settle(() => button(tm.emails.add, dialog()) !== undefined, 'the button')
    await click(el(`[aria-label="${t.settingsUi.about(tm.emails.title)}"]`))
    await settle(() => document.body.textContent!.includes(tm.emails.help), 'the help')
    await click(button(tm.emails.add, dialog()))
    await settle(() => document.body.textContent!.includes(tm.emails.addVerified), 'the line')
  })

  it('says beside the address what verifying it does, only while the server can send mail', async () => {
    for (const mail of [true, false]) {
      await open('profile', '[data-slot="email-verification"]', (d) => {
        d.auth.forgot = mail
        d.features['accounts.multipleEmails'] = false
        Object.assign(d.auth.users[0], { email: 'admin@example.test', emailVerified: false })
      })
      const line = el<HTMLElement>('[data-slot="email-verification"]')!
      if (mail) {
        await settle(() => button(tm.account.verify, line) !== undefined, 'the button')
        // The "?" of the email row.
        expect(await openHelp(el<HTMLElement>('[data-slot="profile-values"]')!)).toBe(tm.account.help)
      } else {
        await new Promise((r) => setTimeout(r, 50))
        expect(line.textContent).toContain(tm.account.unverified)
        expect(el<HTMLElement>('[data-slot="profile-values"] [data-slot="help-popover"]')).toBeNull()
      }
      await m!.unmount()
      m = undefined
    }
  })

  it('says that nobody is blocked', async () => {
    await open('security', '#blocked-heading')
    await settle(() => dialog().textContent!.includes(tbl.section.empty), 'the line')
  })
})

describe('default templates', () => {
  const one = (d: Data) => {
    d.spaces[0].templates = [{ name: 'Meeting', rev: 'r1', meta: {}, body: '' }] as Data['spaces'][number]['templates']
  }

  it('has no row to add a folder default while there is no template', async () => {
    await open('templates', '#template-quick')
    expect(button(tt.defaults.addFolder, dialog())).toBeUndefined()
    expect(button(tt.defaults.setFolder, dialog())).toBeUndefined()
  })

  it('opens the row from a button', async () => {
    await open('templates', '#template-quick', one)
    expect(button(tt.defaults.setFolder, dialog())).toBeUndefined()
    await click(button(tt.defaults.addFolder, dialog()))
    await settle(() => button(tt.defaults.setFolder, dialog()) !== undefined, 'the row')
  })

  it('puts the keyboard back on that button once the default is set', async () => {
    await open('templates', '#template-quick', one)
    const opener = button(tt.defaults.addFolder, dialog())!
    await click(opener)
    await settle(() => el(`select[aria-label="${tt.defaults.folder}"]`) !== null, 'the row')
    for (const label of [tt.defaults.folder, tt.defaults.template]) {
      const select = el<HTMLSelectElement>(`select[aria-label="${label}"]`)!
      await act(async () => {
        select.value = select.options[1].value
        select.dispatchEvent(new Event('change', { bubbles: true }))
      })
    }
    button(tt.defaults.setFolder, dialog())!.focus()
    await click(button(tt.defaults.setFolder, dialog()))
    await settle(() => opener.getAttribute('aria-expanded') === 'false', 'closed')
    expect(document.activeElement).toBe(opener)
  })
})

describe('members', () => {
  it('has the button on the line of the heading, with the count', async () => {
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
        const made = fx.call('POST', '/api/spaces', { name: 'Team' }).body as { id: string }
        localStorage.setItem('pb.space', made.id)
        return ['/settings/members']
      },
    })
    await settle(() => dialog()?.querySelector('#members-heading') != null, 'the members')
    const head = el<HTMLElement>('#members-heading')!
    expect(head.tagName).toBe('H3')
    expect(head.textContent).toMatch(/\(\d+\)/)
    expect(head.parentElement!.querySelector('button')).not.toBeNull()
  })
})

// The lists of the settings are told apart by their room, not by lines (lib/listRow; docs/design/editor-and-frontend.md).
describe('the lists of the settings', () => {
  const sources = import.meta.glob(
    [
      './**/*.tsx',
      '!./**/*.test.tsx',
      '../sessions/*.tsx',
      '../people/{PickBody,csvImport}.tsx',
      '../checks/AttachmentCleanup.tsx',
    ],
    { query: '?raw', import: 'default', eager: true },
  ) as Record<string, string>

  it('draw no rule between two rows', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(40)
    expect(Object.keys(sources).filter((f) => /divide-y|<(Separator|hr)\b/.test(sources[f]!))).toEqual([])
  })

  it('nor do the placeholders that stand for them', async () => {
    const host = document.createElement('div')
    const root = createRoot(host)
    await act(async () => root.render(<BoxRowsSkeleton rows={3} />))
    expect(host.querySelectorAll('[data-skeleton-row]')).toHaveLength(3)
    expect(host.innerHTML).not.toContain('divide-')
    await act(async () => root.unmount())
  })
})
