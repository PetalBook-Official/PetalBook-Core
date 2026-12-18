// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { tr } from '@/i18n/roles'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { addRole, addTenant, setSite, tenancyOn } from '@/testing/adminScene'
import { TenantScope } from '../TenantScope'
import { RolesPanel } from './RolesPanel'

// The Roles page while it is read: its skeleton stands in the page's place and no empty or "off" message is painted
// before the answers are there. Every state of the page seen from the first paint is looked at, not only the last.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

function held() {
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => (release = resolve))
  return { gate, release }
}

const tenantId = { value: '' }
// The panel itself, in the scope of an organisation (the console's own frame, which also waits, is not in the way).
async function open(hold: (url: string) => boolean, custom: boolean, off = false) {
  const h = held()
  m = await mount(
    <TenantScope tenant="01TNACMEXX">
      <div data-slot="admin-page-content">
        <RolesPanel />
      </div>
    </TenantScope>,
    {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        empty: true,
        data: (d) => {
          tenancyOn(d)
          tenantId.value = addTenant(d, 'acme', 'Acme').id
          if (custom) addRole(d, tenantId.value, { name: 'Auditors', keys: ['tenant.users.read'] })
          if (off) {
            setSite(d, 'features.customRoles', false)
          }
        },
      },
      delay: (_method, url) => (hold(url) ? h.gate : 0),
    },
  )
  return h
}

// Every text the page has had, from the moment it was mounted.
function watchText() {
  const seen: string[] = []
  const note = () => seen.push(document.querySelector('[data-slot="admin-page-content"]')?.textContent ?? '')
  const observer = new MutationObserver(note)
  observer.observe(document.body, { subtree: true, childList: true, characterData: true })
  note()
  return { seen, stop: () => observer.disconnect() }
}

const EMPTY_WORDS = [tr.offHelp, tr.noneExample.tenant, tr.noneExample.space]
const content = () => document.querySelector<HTMLElement>('[data-slot="admin-page-content"]')
const skeleton = () => content()?.querySelector('[data-skeleton]') ?? null

describe('the Roles page while it is read', () => {
  it('shows a skeleton, and not the "capability off" message, while the organisation’s features are asked', async () => {
    const h = await open((url) => url.startsWith(`/api/admin/tenants/${tenantId.value}/settings`), false)
    const w = watchText()
    await settle(() => content() !== null, 'the page')
    expect(skeleton()).not.toBeNull()
    for (const words of EMPTY_WORDS) expect(content()!.textContent).not.toContain(words)
    // Everything painted before the answer came: none of the empty or "off" words, in any render.
    const whileHeld = w.seen.length
    expect(whileHeld).toBeGreaterThan(0)
    h.release()
    await settle(() => document.querySelector('[data-slot="roles-page"]') !== null, 'the roles')
    w.stop()
    for (const words of EMPTY_WORDS) expect(w.seen.slice(0, whileHeld).some((s) => s.includes(words))).toBe(false)
    // The "off" note is never painted at all in an organisation that has the feature on; "none yet" may be, once known.
    expect(w.seen.some((s) => s.includes(tr.offHelp))).toBe(false)
  })

  it('shows a skeleton, and not "no custom roles", while the roles are asked', async () => {
    const h = await open((url) => url === `/api/admin/tenants/${tenantId.value}/roles`, true)
    const w = watchText()
    await settle(() => skeleton() !== null, 'the skeleton')
    for (const words of EMPTY_WORDS) expect(content()!.textContent).not.toContain(words)
    h.release()
    await settle(() => document.querySelector('[data-slot="roles-page"]') !== null, 'the roles')
    w.stop()
    expect(w.seen.some((s) => EMPTY_WORDS.some((words) => s.includes(words)))).toBe(false)
    expect(content()!.textContent).toContain('Auditors')
  })

  it('still says that custom roles are off when the organisation has them off, once that is known', async () => {
    await open(() => false, false, true)
    await settle(() => (content()?.textContent ?? '').includes(tr.offHelp), 'the note')
    expect(skeleton()).toBeNull()
  })
})
