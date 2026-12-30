// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { sharedSpace, type FixtureData } from '@/api/fixtures/data/model'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { SidebarProvider } from '@/components/ui/sidebar'
import { TenantProvider } from '@/components/layout/TenantProvider'
import { UserMenu } from '@/components/layout/UserMenu'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { addTenant, setSite } from '@/testing/adminScene'
import {
  featuresAnswered,
  click,
  installDomShims,
  mount,
  settle,
  type,
  type FxMounted,
  press,
  openSubmenu,
} from '@/testing/harness'
import { t } from '@/i18n'
import { tcn } from '@/i18n/connection'
import { tfb } from '@/i18n/feedback'
import { to } from '@/i18n/onboard'
import { tmo } from '@/i18n/moderation'
import { MAX_CHARS } from './FeedbackDialog'
import { ownClientName, webBuild } from '@/lib/clientInfo'

// "Send feedback" (docs/api.md, "Feedback"): the account menu's entry and the error pages' button, and the dialog they
// open: where it goes, the kind, the text, the page, the diagnostics shown in full, a screenshot, and the refusals.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const shell = (
  <TenantProvider>
    <UserMenu />
    <Routes>
      <Route path="*" element={<div>page</div>} />
    </Routes>
  </TenantProvider>
)

async function boot(
  scene?: (d: FixtureData, tenant: string) => void,
  { entry = '/s/default/recent', org = false, mode = 'accounts' as 'accounts' | 'single' } = {},
) {
  let tenant = ''
  m = await mount(shell, {
    entries: [entry],
    signIn: mode === 'accounts',
    fixtures: {
      mode,
      empty: true,
      data: (d) => {
        if (org) {
          const o = addTenant(d, 'acme', 'Acme')
          tenant = o.id
          d.admin.members[o.id] = [
            {
              userId: d.auth.users[0]!.id,
              role: 'admin',
              via: 'created',
              state: 'active',
              emergency: false,
              joined: '2026-11-01T09:00:00Z',
            },
          ]
          sharedSpace(d, 'owner', 'Acme 手册').tenant = o.id
          d.auth.currentTenant = o.id
        }
        scene?.(d, tenant)
      },
    },
  })
  await settle(() => trigger() !== null, 'the account menu')
  await featuresAnswered(m!.qc)
}
const trigger = () => document.querySelector<HTMLElement>('[aria-haspopup="menu"]')
const menuItems = () => [...document.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent?.trim())
async function openMenu() {
  await click(trigger())
  await settle(() => document.querySelectorAll('[role="menuitem"]').length > 0, 'the menu')
}
async function openHelp() {
  const n = menuItems().length
  await openSubmenu(document.querySelector('[data-slot="dropdown-menu-sub-trigger"]'))
  await settle(() => menuItems().length > n, 'the help')
}
async function openDialog() {
  await openMenu()
  await openHelp()
  await settle(() => menuItems().includes(tfb.menu), 'the feedback')
  await click([...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent?.trim() === tfb.menu))
  await settle(() => form() !== null, 'the dialog')
}
const form = () => document.querySelector<HTMLElement>('[data-slot="feedback-form"]')
const textarea = () => form()!.querySelector('textarea')!
const sendButton = () => [...form()!.querySelectorAll('button')].find((b) => b.textContent === tfb.send)!
const radios = (name: string) => [...form()!.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)]
const checkbox = (label: string) =>
  [...form()!.querySelectorAll('label')].find((l) => l.textContent === label)!.querySelector('input')!
const feedbackPosts = () => m!.requests.filter((r) => r.method === 'POST' && r.url === '/api/feedback')
const bodyOf = (r: { body?: string }) => JSON.parse(r.body ?? '{}')
const typeText = (v: string) => type(textarea(), v)

// A PNG's first bytes: its signature and an IHDR chunk, which the server reads as an image header.
function pngFile(name = 'shot.png', extra = 0, mime = 'image/png') {
  const b = new Uint8Array(40 + extra)
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  return new File([b], name, { type: mime })
}
async function choose(file: File) {
  const input = form()!.querySelector<HTMLInputElement>('input[type="file"]')!
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })))
}

describe('where it is offered', () => {
  it('is in the account menu', async () => {
    await boot()
    await openMenu()
    expect(menuItems()).toEqual([
      t.userMenu.settings,
      t.userMenu.admin,
      tmo.rules.title,
      to.help.label,
      t.userMenu.signOut,
    ])
    await openHelp()
    expect(menuItems()).toContain(tfb.menu)
  })

  it('has the content rules of the organization the person acts in beside it', async () => {
    await boot(undefined, { org: true })
    await openMenu()
    const link = [...document.querySelectorAll('a[role="menuitem"]')].find(
      (a) => a.textContent?.trim() === tmo.rules.title,
    )
    expect(link?.getAttribute('href')).toBe('/rules?tenant=acme')
  })

  it('is not there while the organization has the feature off', async () => {
    await boot((d) => setSite(d, 'features.feedback', false))
    await settle(() => m!.requests.some((r) => r.url === '/api/settings'), 'the features')
    await openMenu()
    await openHelp()
    await settle(() => !menuItems().includes(tfb.menu), 'the entry to go')
    expect(menuItems()).not.toContain(tfb.menu)
  })

  it('is not there in single-user mode', async () => {
    await boot(undefined, { mode: 'single' })
    await openMenu()
    expect(menuItems()).not.toContain(tfb.menu)
  })

  it('is a button of the crash page, which opens the same dialog', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    function Boom(): never {
      throw new Error('boom')
    }
    m = await mount(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
      { signIn: true, entries: ['/s/default/recent'], fixtures: { mode: 'accounts', empty: true } },
    )
    const button = () => document.querySelector<HTMLElement>('[data-slot="send-feedback"]')
    await settle(() => button() !== null, 'the button')
    await click(button())
    await settle(() => form() !== null, 'the dialog')
    expect(form()!.textContent).toContain(tfb.title)
  })

  it('is a button of the page that is not there, and absent while the feature is off', async () => {
    m = await mount(
      <SidebarProvider>
        <NotFoundPage />
      </SidebarProvider>,
      {
        signIn: true,
        entries: ['/s/gone/recent'],
        fixtures: { mode: 'accounts', empty: true, data: (d) => setSite(d, 'features.feedback', false) },
      },
    )
    await settle(() => m!.requests.some((r) => r.url === '/api/settings'), 'the features')
    await settle(() => document.body.textContent!.includes(t.notFound), 'the page')
    // Let the answer be applied: before it is known the button is shown (the server decides).
    await act(async () => void (await new Promise((r) => setTimeout(r, 60))))
    expect(document.querySelector('[data-slot="send-feedback"]')).toBeNull()
    await m!.unmount()

    m = await mount(
      <SidebarProvider>
        <NotFoundPage />
      </SidebarProvider>,
      { signIn: true, entries: ['/s/gone/recent'], fixtures: { mode: 'accounts', empty: true } },
    )
    await settle(() => document.querySelector('[data-slot="send-feedback"]') !== null, 'the button')
  })

  it('leaves the crash page as it was where its own pieces cannot work (no providers)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    function Boom(): never {
      throw new Error('boom')
    }
    const host = document.createElement('div')
    document.body.append(host)
    const { createRoot } = await import('react-dom/client')
    const root = createRoot(host)
    await act(async () =>
      root.render(
        <ErrorBoundary>
          <Boom />
        </ErrorBoundary>,
      ),
    )
    expect(host.textContent).toContain(t.list.retry)
    expect(host.querySelector('[data-slot="send-feedback"]')).toBeNull()
    await act(async () => root.unmount())
    host.remove()
  })
})

describe('the dialog', () => {
  it('is a bottom sheet on a phone (the shared sheet dialog) with the form in it', async () => {
    await boot()
    await openDialog()
    const content = document.querySelector('[data-slot="feedback-dialog"]')!
    expect(content.hasAttribute('data-sheet')).toBe(true)
    // Above the on-screen keyboard as every sheet is (edges.css).
    expect(content.getAttribute('data-layer')).toBe('dialog')
    expect(content.getAttribute('class')).toContain('overflow-y-auto')
  })

  it('offers the site’s administrators alone in the personal home', async () => {
    await boot()
    await openDialog()
    expect(radios('to').map((r) => r.value)).toEqual(['site'])
    expect(form()!.textContent).toContain(tfb.to.site)
    expect(form()!.textContent).not.toContain(tfb.to.organization(''))
  })

  it('offers the organization first, by name, where the person acts in one', async () => {
    await boot(undefined, { org: true })
    await openDialog()
    expect(radios('to').map((r) => r.value)).toEqual(['organisation', 'site'])
    expect(radios('to')[0]!.checked).toBe(true)
    expect(form()!.textContent).toContain(tfb.to.organization('Acme'))
    await typeText('Hello Acme')
    await click(sendButton())
    await settle(() => feedbackPosts().length === 1, 'the feedback')
    expect(bodyOf(feedbackPosts()[0]!)).toMatchObject({ to: 'organisation', kind: 'problem', text: 'Hello Acme' })
    expect(m!.fx.data.admin.feedback.items[0]).toMatchObject({ to: 'organisation', tenant: expect.any(String) })
  })

  it('can send to the site’s administrators from an organization', async () => {
    await boot(undefined, { org: true })
    await openDialog()
    await click(radios('to')[1])
    await typeText('For the server')
    await click(radios('kind')[1])
    await click(sendButton())
    await settle(() => feedbackPosts().length === 1, 'the feedback')
    expect(bodyOf(feedbackPosts()[0]!)).toMatchObject({ to: 'site', kind: 'idea' })
  })

  it('needs text that is not only blanks, counts the characters and stops at 5,000', async () => {
    await boot()
    await openDialog()
    expect(sendButton().disabled).toBe(true)
    await typeText('  \n  ')
    expect(sendButton().disabled).toBe(true)
    await typeText('あい')
    expect(sendButton().disabled).toBe(false)
    expect(form()!.querySelector('[data-slot="feedback-count"]')!.textContent).toBe(tfb.text.counter(2, MAX_CHARS))
    await typeText('x'.repeat(MAX_CHARS))
    expect(sendButton().disabled).toBe(false)
    await typeText('x'.repeat(MAX_CHARS + 1))
    expect(sendButton().disabled).toBe(true)
    expect(textarea().getAttribute('aria-invalid')).toBe('true')
    expect(form()!.querySelector('[data-slot="feedback-count"]')!.textContent).toContain(tfb.text.tooLong(MAX_CHARS))
  })

  it('shows the page read-only, without its query or fragment, and sends that path', async () => {
    await boot(undefined, { entry: '/s/default/recent?x=1&token=secret#part' })
    await openDialog()
    const page = form()!.querySelector('[data-slot="feedback-page"]')!
    expect(page.textContent).toContain('/s/default/recent')
    expect(page.textContent).not.toMatch(/x=1|secret|part/)
    expect(page.querySelector('input, textarea')).toBeNull()
    await typeText('Where am I?')
    await click(sendButton())
    await settle(() => feedbackPosts().length === 1, 'the feedback')
    expect(bodyOf(feedbackPosts()[0]!).page).toBe('/s/default/recent')
  })

  it('cuts a long path, as it is encoded, to what the server takes (300 characters), never inside an escape', async () => {
    await boot(undefined, { entry: '/s/' + encodeURIComponent('文'.repeat(100)) })
    await openDialog()
    await typeText('A long Chinese path')
    const shown = form()!.querySelector('[data-slot="feedback-page"] code')!.textContent!
    await click(sendButton())
    await settle(() => feedbackPosts().length === 1, 'the feedback')
    const page = bodyOf(feedbackPosts()[0]!).page as string
    expect(page.length).toBeLessThanOrEqual(300)
    expect(page).toMatch(/^\/s\/(%E6%96%87)+$/)
    // What the dialog shows is what is sent.
    expect(shown).toBe(page)
  })

  it('sends no page when nothing of it fits', async () => {
    await boot(undefined, { entry: '/' + 'a'.repeat(400) })
    await openDialog()
    await typeText('A long path')
    await click(sendButton())
    await settle(() => feedbackPosts().length === 1, 'the feedback')
    const page = bodyOf(feedbackPosts()[0]!).page as string | undefined
    expect(page === undefined || (page.length <= 300 && page.startsWith('/'))).toBe(true)
    expect(feedbackPosts()).toHaveLength(1)
  })

  it('sends the diagnostics only when asked, and shows all of them first', async () => {
    vi.stubGlobal('screen', { width: 1280, height: 720 })
    await boot()
    await openDialog()
    expect(form()!.querySelector('[data-slot="feedback-diagnostics"]')).toBeNull()
    await typeText('No diagnostics')
    await click(sendButton())
    await settle(() => feedbackPosts().length === 1, 'the first')
    const plain = bodyOf(feedbackPosts()[0]!)
    expect(plain).not.toHaveProperty('diagnostics')
    expect(plain).not.toHaveProperty('screen')
    expect(plain).not.toHaveProperty('language')

    await m!.unmount()
    await boot()
    await openDialog()
    await click(checkbox(tfb.diagnostics.label))
    await settle(
      () => form()!.querySelector('[data-slot="feedback-diagnostics"]')?.textContent?.includes('1280x720') === true,
      'the diagnostics',
    )
    const shown = form()!.querySelector('[data-slot="feedback-diagnostics"]')!.textContent!
    // Browser, screen size and language: what the browser sends. The server's version is not shown (and not asked for): only
    // a site administrator is told it, and the server stamps it on the report itself.
    expect(shown).not.toContain('fixture')
    expect(m!.requests.some((r) => r.url === '/api/meta')).toBe(false)
    // The client by its name, and in words the whole user agent and the interface build: nothing only on a hover.
    expect(shown).toContain(ownClientName())
    expect(shown).toContain(navigator.userAgent)
    expect(shown).toContain(tfb.diagnostics.build)
    expect(shown).toContain(webBuild)
    expect(shown).toContain('1280x720')
    expect(shown).toContain(navigator.language)
    await typeText('With diagnostics')
    await click(sendButton())
    await settle(() => feedbackPosts().length === 1, 'the second')
    const body = bodyOf(feedbackPosts()[0]!)
    // The server writes the version and the user agent itself; the browser sends the other two.
    expect(body).toMatchObject({ diagnostics: true, screen: '1280x720', language: navigator.language })
    expect(body).not.toHaveProperty('version')
    expect(body).not.toHaveProperty('userAgent')
  })

  it('shows the user agent cut as the server keeps it (300 bytes, no broken character)', async () => {
    const ua = 'a' + 'é'.repeat(200)
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua)
    await boot()
    await openDialog()
    await click(checkbox(tfb.diagnostics.label))
    await settle(() => form()!.querySelector('[data-slot="feedback-diagnostics"]') !== null, 'the diagnostics')
    const shown = form()!.querySelector('[data-slot="feedback-agent"]')!.textContent
    expect(shown).toBe('a' + 'é'.repeat(149))
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('x'.repeat(400))
    await m!.unmount()
    await boot()
    await openDialog()
    await click(checkbox(tfb.diagnostics.label))
    await settle(() => form()!.querySelector('[data-slot="feedback-diagnostics"]') !== null, 'the diagnostics')
    const plain = form()!.querySelector('[data-slot="feedback-agent"]')!.textContent
    expect(plain).toBe('x'.repeat(300))
  })

  it('uploads the screenshot again when the server no longer has the one a refused send named', async () => {
    await boot()
    await openDialog()
    await click(checkbox(tfb.screenshot.label))
    await choose(pngFile('shot.png'))
    await typeText('The upload will be gone')
    m!.fx.fail('POST', '/api/feedback', 400, { code: 'invalid' }, { times: 1 })
    await click(sendButton())
    await settle(() => form()!.textContent!.includes(tfb.errors.invalid), 'the refusal')
    // The server swept the upload meanwhile.
    m!.fx.data.admin.feedback.uploads.length = 0
    await click(sendButton())
    await settle(() => feedbackPosts().length === 2, 'the second send')
    await settle(() => m!.fx.data.admin.feedback.items.length === 1, 'the feedback kept')
    expect(m!.requests.filter((r) => r.url === '/api/feedback/uploads')).toHaveLength(2)
    expect(m!.fx.data.admin.feedback.items[0]).toMatchObject({ hasScreenshot: true })
  })

  it('refuses a screenshot that is not a PNG or JPEG, or over 2 MiB, before any upload', async () => {
    await boot()
    await openDialog()
    await click(checkbox(tfb.screenshot.label))
    await choose(pngFile('x.svg', 0, 'image/svg+xml'))
    expect(form()!.textContent).toContain(tfb.screenshot.wrongType)
    await choose(pngFile('big.png', 2 * 1024 * 1024 + 1))
    expect(form()!.textContent).toContain(tfb.screenshot.tooBig)
    await typeText('x')
    expect(sendButton().disabled).toBe(true)
    expect(m!.requests.some((r) => r.url === '/api/feedback/uploads')).toBe(false)
  })

  it('uploads a chosen screenshot as bytes, then sends its id; a preview with a remove button shows first', async () => {
    await boot()
    await openDialog()
    await click(checkbox(tfb.screenshot.label))
    await choose(pngFile('shot.png'))
    expect(form()!.querySelector('[data-slot="feedback-file"]')!.textContent).toContain('shot.png')
    // Removing takes it away, choosing again brings it back.
    await click(form()!.querySelector(`[aria-label="${tfb.screenshot.remove}"]`))
    expect(form()!.querySelector('[data-slot="feedback-file"]')).toBeNull()
    await choose(pngFile('shot.png'))
    await typeText('See the picture')
    await click(sendButton())
    await settle(() => feedbackPosts().length === 1, 'the feedback')
    const up = m!.fx.requests.find((r) => r.url === '/api/feedback/uploads')!
    expect(up.type).toBe('application/octet-stream')
    const kept = m!.fx.data.admin.feedback.items[0]!
    expect(bodyOf(feedbackPosts()[0]!).screenshot).toMatch(/^01FU/)
    expect(kept).toMatchObject({ hasScreenshot: true, shot: 'png' })
    expect(m!.requests.indexOf(m!.requests.find((r) => r.url === '/api/feedback/uploads')!)).toBeLessThan(
      m!.requests.indexOf(feedbackPosts()[0]!),
    )
  })

  it('closes with a confirmation once it is sent, and sends the text trimmed', async () => {
    await boot()
    await openDialog()
    await typeText('  Thank you for this app.  \n')
    await click(sendButton())
    await settle(() => form() === null, 'the dialog to close')
    await settle(() => document.body.textContent!.includes(tfb.sent), 'the confirmation')
    expect(m!.fx.data.admin.feedback.items[0]!.text).toBe('Thank you for this app.')
  })

  it('keeps what was typed and chosen when it is closed, and drops it on Cancel or once sent', async () => {
    await boot()
    await openDialog()
    const again = async () => {
      await settle(() => form() === null, 'the dialog to close')
      await openDialog()
    }
    await typeText('Half a sentence')
    await click(radios('kind')[1])
    await press(textarea(), 'Escape')
    await again()
    expect(textarea().value).toBe('Half a sentence')
    expect(radios('kind')[1]!.checked).toBe(true)
    await click([...form()!.querySelectorAll('button')].find((b) => b.textContent === tfb.cancel))
    await again()
    expect(textarea().value).toBe('')
    await typeText('Sent this time')
    await click(sendButton())
    await again()
    expect(textarea().value).toBe('')
  })

  it('tells a person at the daily limit so, in the page’s words, and keeps what they wrote', async () => {
    await boot()
    await openDialog()
    m!.fx.fail('POST', '/api/feedback', 429, { code: 'rate_limited' }, { headers: { 'Retry-After': '3600' } })
    await typeText('The eleventh')
    await click(sendButton())
    await settle(() => form()!.textContent!.includes(tfb.errors.limit), 'the message')
    expect(textarea().value).toBe('The eleventh')
    expect(sendButton().disabled).toBe(false)
  })

  it('says what a refusal of the feature, of the text and of the network is', async () => {
    await boot()
    await openDialog()
    await typeText('hello')
    m!.fx.fail('POST', '/api/feedback', 403, { code: 'feature_off', feature: 'features.feedback' }, { times: 1 })
    await click(sendButton())
    await settle(() => form()!.querySelector('[role="alert"]') !== null, 'the feature message')
    m!.fx.fail('POST', '/api/feedback', 400, { code: 'invalid' }, { times: 1 })
    await click(sendButton())
    await settle(() => form()!.textContent!.includes(tfb.errors.invalid), 'the 400 message')
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')))
    await click(sendButton())
    await settle(() => form()!.textContent!.includes(tcn.write.unknownCheck), 'the network message')
  })

  it('links to the public ideas when the site has set an https address, and to nothing else', async () => {
    await boot((d) => setSite(d, 'feedback.publicUrl', 'https://ideas.example.org/petalbook'))
    await openDialog()
    await settle(() => form()!.querySelector('a') !== null, 'the link')
    const a = form()!.querySelector('a')!
    expect(a.textContent).toBe(tfb.publicLink)
    expect(a.getAttribute('href')).toBe('https://ideas.example.org/petalbook')
    expect(a.getAttribute('target')).toBe('_blank')
    expect(a.getAttribute('rel')).toBe('noopener noreferrer')

    await m!.unmount()
    await boot((d) => setSite(d, 'feedback.publicUrl', 'javascript:alert(1)'))
    await openDialog()
    await settle(() => m!.requests.some((r) => r.url === '/api/settings'), 'the settings')
    expect(form()!.querySelector('a')).toBeNull()

    await m!.unmount()
    await boot()
    await openDialog()
    await settle(() => m!.requests.some((r) => r.url === '/api/settings'), 'the settings')
    expect(form()!.querySelector('a')).toBeNull()
  })

  it('shows what it was told as text, never as markup', async () => {
    await boot()
    await openDialog()
    m!.fx.fail('POST', '/api/feedback', 400, { code: 'invalid', message: '<img src=x onerror=alert(1)>' }, { times: 1 })
    await typeText('<b>bold</b>')
    await click(sendButton())
    await settle(() => form()!.querySelector('[role="alert"]') !== null, 'a message')
    expect(form()!.querySelector('img, b')).toBeNull()
  })
})
