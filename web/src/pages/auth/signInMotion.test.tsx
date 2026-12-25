// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import ReportPage from '@/pages/ReportPage'
import RulesPage from '@/pages/RulesPage'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { recordMotion } from '@/testing/motionRecord'
import LoginPage from './LoginPage'
import { ForgotPage, RegisterPage } from './mailChunks'
import { RegisterPage as RegisterForm } from './MailPages'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
let motion: ReturnType<typeof recordMotion> | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  motion?.stop()
  motion = undefined
  vi.unstubAllGlobals()
})

const at = (path: string, element: React.ReactNode) => (
  <Routes>
    <Route path={path} element={element} />
    <Route path="*" element={<div>elsewhere</div>} />
  </Routes>
)
const input = (selector: string) => document.querySelector<HTMLInputElement>(selector)!

describe('register: join, or create an organization', () => {
  const open = async () => {
    m = await mount(at('/register', <RegisterForm />), {
      entries: ['/register'],
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          d.auth.register = true
          d.auth.registerMode = 'open'
          d.features['features.tenancy'] = true
          d.auth.orgCreation = true
        },
      },
    })
    await settle(() => document.querySelector('[role="radiogroup"]') !== null, 'the choice')
  }
  const choose = (n: number) => click(document.querySelectorAll('[role="radio"]')[n])

  it('opens and closes the two fields, moves no step, and keeps what was typed', async () => {
    await open()
    await type(input('input[autocomplete="name"]'), 'Tang')
    motion = recordMotion()
    await choose(1)
    expect(input('input[autocomplete="organization"]').closest('[data-slot="reveal"]')).not.toBeNull()
    expect(motion.opening()).toHaveLength(1)
    // No step: nothing is carried to another place, and no height is moved for one.
    expect(motion.played.filter((p) => p.frames.some((f) => 'transform' in f))).toEqual([])
    expect(document.querySelector('[data-motion-room]')).toBeNull()
    expect(input('input[autocomplete="name"]').value).toBe('Tang')
    await choose(0)
    expect(motion.closing()).toHaveLength(1)
    expect(input('input[autocomplete="name"]').value).toBe('Tang')
  })

  it('opens the refusal of the agreement', async () => {
    await open()
    motion = recordMotion()
    await click(document.querySelector('form button[type="submit"]'))
    const error = document.querySelector('[data-slot="agreement"] p')!
    expect(error.closest('[data-slot="reveal"]')).not.toBeNull()
  })
})

it('has read the pages one goes on to from sign-in, so the first visit draws no wait', async () => {
  m = await mount(at('/login', <LoginPage />), { entries: ['/login'], fixtures: { mode: 'accounts' } })
  await vi.waitFor(() => expect(RegisterPage.ready() && ForgotPage.ready()).toBeTruthy(), { timeout: 8000 })
}, 15_000)

describe('the content rules and the report page, while the session is read', () => {
  for (const [name, Page] of [
    ['rules', RulesPage],
    ['report', ReportPage],
  ] as const)
    it(`${name}: stand in the card of the pages without a session`, async () => {
      vi.stubGlobal('fetch', () => new Promise(() => {}))
      const host = document.body.appendChild(document.createElement('div'))
      const root = createRoot(host)
      await act(async () =>
        root.render(
          <QueryClientProvider client={new QueryClient()}>
            <MemoryRouter>
              <Page />
            </MemoryRouter>
          </QueryClientProvider>,
        ),
      )
      expect(host.querySelector('[data-slot="auth-shell"]')).not.toBeNull()
      await act(async () => root.unmount())
      host.remove()
    })
})
