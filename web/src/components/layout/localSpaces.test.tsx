// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { markSignedIn } from '@/api/client'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { emptySpace, LOCAL_DATA_DIR, type FixtureData } from '@/api/fixtures/data/model'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import type { SessionInfo } from '@/api/types'
import { isEngineManaged, isLocalMulti } from '@/lib/localSpaces'
import { t } from '@/i18n'
import { apiErrorText } from '@/i18n/apiErrors'
import { click, installDomShims, press, settle, type } from '@/testing/harness'
import { expectCompactHit } from '@/testing/touch'

// The engine of several local spaces (`serve --data`) in the real app shell, against the fixture server that plays
// it: switching, making, adopting, renaming and removing spaces, and the page that asks for a first one.

beforeAll(installDomShims)

let host: HTMLElement | undefined
let root: Root | undefined
const realFetch = globalThis.fetch
let realMatchMedia: typeof window.matchMedia

beforeEach(() => {
  localStorage.clear()
  realMatchMedia = window.matchMedia
})
afterEach(async () => {
  if (root) await act(async () => root!.unmount())
  host?.remove()
  document.body.innerHTML = ''
  globalThis.fetch = realFetch
  window.matchMedia = realMatchMedia
  vi.unstubAllGlobals()
  markSignedIn()
  root = host = undefined
  vi.resetModules()
})

// A window of this width: the media queries the app asks (a max-width, as the phone and tablet layouts do) answer for it.
function setWidth(width: number) {
  vi.stubGlobal('innerWidth', width)
  window.matchMedia = ((query: string) => {
    const max = /max-width:\s*(\d+)px/.exec(query)
    const min = /min-width:\s*(\d+)px/.exec(query)
    const matches = (max ? width <= Number(max[1]) : true) && (min ? width >= Number(min[1]) : true)
    return {
      matches: !/pointer|hover/.test(query) && matches,
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
      onchange: null,
    }
  }) as typeof window.matchMedia
}

async function boot(options: { local?: boolean; scene?: (d: FixtureData) => void; path?: string } = {}) {
  const fx = createFixtureServer({
    now: () => Date.now(),
    mode: 'single',
    local: options.local ?? true,
    data: (d) => {
      if (options.local ?? true) {
        d.spaces[0].info.name = 'My notes'
        d.spaces.push(emptySpace({ id: '01FSRESEAR', name: 'Research', path: '/home/demo/research' }))
      }
      options.scene?.(d)
    },
  })
  globalThis.fetch = fixtureFetch(fx)
  window.history.pushState({}, '', options.path ?? '/')
  const { default: App } = await import('@/App')
  // The tour is not what is looked at here, and would open over it.
  const { writeOnboarding } = await import('@/lib/onboarding')
  for (const u of fx.data.auth.users) writeOnboarding(u.id, 'skipped')
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<App />))
  return fx
}

const text = () => document.body.textContent ?? ''
const where = () => window.location.pathname.replace(/\/$/, '')
const trigger = () => document.querySelector<HTMLElement>(`button[aria-label^="${t.spaces.switcher}"]`)
const item = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"],[role="menuitemradio"]')].find((e) =>
    (e.getAttribute('aria-label') ?? e.textContent)?.includes(label),
  )
const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((b) => b.textContent === label)
// The last one: on a phone the sidebar is a sheet, a dialog too, and the form opens over it.
const dialog = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].at(-1) ?? null
const field = (label: string) => {
  const l = [...document.querySelectorAll<HTMLLabelElement>('[role="dialog"] label')].find((x) =>
    x.textContent?.startsWith(label),
  )
  return (l ? document.getElementById(l.htmlFor) : undefined) as HTMLInputElement
}
const checkbox = (label: string) =>
  [...document.querySelectorAll<HTMLLabelElement>('[role="dialog"] label')]
    .find((l) => l.textContent?.includes(label))
    ?.querySelector<HTMLInputElement>('input[type="checkbox"]')

// Waits for the app to show a space, then opens the switcher's menu on `label`.
async function openMenu(label: string) {
  await settle(() => trigger() !== null, 'the space switcher')
  await click(trigger())
  await settle(() => item(label) !== undefined, `the menu item ${label}`)
}
const calls = (fx: FixtureServer, method: string) =>
  fx.requests.filter((r) => r.method === method && /^\/api\/spaces/.test(r.url))

describe('the gate', () => {
  it('is on for the engine of several spaces only', () => {
    const single = { mode: 'single', user: null, setup: false } as SessionInfo
    expect(isLocalMulti({ ...single, local: { multiSpace: true } })).toBe(true)
    expect(isLocalMulti(single)).toBe(false)
    expect(isLocalMulti({ ...single, local: { multiSpace: false } })).toBe(false)
    expect(isLocalMulti({ ...single, mode: 'accounts', local: { multiSpace: true } })).toBe(false)
    expect(isLocalMulti(undefined)).toBe(false)
  })

  it('takes a space for engine-made by its folder in the data folder, never by the name', () => {
    expect(isEngineManaged({ managed: true })).toBe(true)
    expect(isEngineManaged({ managed: false })).toBe(false)
    expect(isEngineManaged({})).toBe(false)
  })
})

describe('the switcher', () => {
  it('is in the sidebar of the engine of several spaces, with the spaces to switch to', async () => {
    await boot()
    await openMenu('Research')
    expect(item('My notes')).toBeDefined()
    expect(item(t.spaces.new)).toBeDefined()
    expect(item(t.spaces.removeFromApp)).toBeDefined()
    await click(item('Research'))
    await settle(() => where() === '/s/01FSRESEAR', 'the other space')
  })

  it('is not there in `--space` mode, whose sidebar is as before', async () => {
    await boot({ local: false })
    await settle(() => text().includes('Inbox') || where().startsWith('/s/'), 'the space')
    expect(trigger()).toBeNull()
    expect(text()).not.toContain(t.spaces.removeFromApp)
  })

  it('has no organization controls', async () => {
    await boot()
    await settle(() => trigger() !== null, 'the switcher')
    expect(document.querySelector('[data-slot="tenant-switcher"]')).toBeNull()
  })
})

describe('making a space', () => {
  it('makes a space of its own from a name, and opens it', async () => {
    const fx = await boot()
    await openMenu(t.spaces.new)
    await click(item(t.spaces.new))
    await settle(() => field(t.spaces.nameLabel) !== undefined, 'the form')
    expect(field(t.spaces.pathLabel)).toBeUndefined()
    await type(field(t.spaces.nameLabel), '  Poems ')
    await click(button(t.spaces.create))
    await settle(() => where().startsWith('/s/') && where() !== '/s/default', 'the new space')
    const post = calls(fx, 'POST').at(-1)!
    expect(JSON.parse(post.body!)).toEqual({ name: 'Poems', inbox: t.inbox.folderName })
    expect(fx.data.spaces.map((s) => s.info.name)).toContain('Poems')
    await settle(() => text().includes('Poems'), 'the name in the sidebar')
  })

  it('refuses an empty name without asking the engine', async () => {
    // Wherever the fields were scrolled to, the wrong one comes into view.
    const seen: Element[] = []
    Element.prototype.scrollIntoView = function () {
      seen.push(this)
    }
    const fx = await boot()
    await openMenu(t.spaces.new)
    await click(item(t.spaces.new))
    await settle(() => button(t.spaces.create) !== undefined, 'the form')
    await click(button(t.spaces.create))
    await settle(() => dialog()!.textContent!.includes(t.spaces.nameInvalid), 'the refusal')
    expect(seen.at(-1)).toBe(field(t.spaces.nameLabel))
    expect(calls(fx, 'POST')).toHaveLength(0)
  })

  it('makes a space of an existing folder by its path, named after the folder when no name is given', async () => {
    const fx = await boot()
    await openMenu(t.spaces.new)
    await click(item(t.spaces.new))
    await settle(() => checkbox(t.spaces.useFolder) !== undefined, 'the form')
    await click(checkbox(t.spaces.useFolder))
    await settle(() => field(t.spaces.pathLabel) !== undefined, 'the path field')
    await type(field(t.spaces.pathLabel), '/home/demo/Books')
    await click(button(t.spaces.create))
    await settle(() => where().startsWith('/s/') && where() !== '/s/default', 'the adopted space')
    expect(JSON.parse(calls(fx, 'POST').at(-1)!.body!)).toEqual({ path: '/home/demo/Books' })
    expect(fx.data.spaces.at(-1)!.info).toMatchObject({ name: 'Books', path: '/home/demo/Books' })
  })

  it('asks for the path once the box is ticked', async () => {
    const fx = await boot()
    await openMenu(t.spaces.new)
    await click(item(t.spaces.new))
    await settle(() => checkbox(t.spaces.useFolder) !== undefined, 'the form')
    await click(checkbox(t.spaces.useFolder))
    await type(field(t.spaces.nameLabel), 'Books')
    await click(button(t.spaces.create))
    await settle(() => dialog()!.textContent!.includes(t.spaces.pathRequired), 'the refusal')
    expect(calls(fx, 'POST')).toHaveLength(0)
  })

  it('says so when the folder is a space already, or cannot be one', async () => {
    const fx = await boot()
    await openMenu(t.spaces.new)
    await click(item(t.spaces.new))
    await settle(() => checkbox(t.spaces.useFolder) !== undefined, 'the form')
    await click(checkbox(t.spaces.useFolder))
    await type(field(t.spaces.pathLabel), '/home/demo/research/')
    await click(button(t.spaces.create))
    await settle(() => dialog()!.textContent!.includes(t.spaces.pathTaken), 'the folder is a space already')
    await type(field(t.spaces.pathLabel), 'notes')
    await click(button(t.spaces.create))
    await settle(() => dialog()!.textContent!.includes('absolute'), 'the engine refuses a relative path')
    // The dialog stays, with what was typed.
    expect(field(t.spaces.pathLabel).value).toBe('notes')
    expect(fx.data.spaces).toHaveLength(2)
  })
})

describe('renaming', () => {
  it('renames the space in use', async () => {
    const fx = await boot()
    await openMenu(t.spaces.rename)
    await click(item(t.spaces.rename))
    await settle(() => field(t.spaces.nameLabel) !== undefined, 'the form')
    await type(field(t.spaces.nameLabel), 'Daily notes')
    await click(button(t.spaces.save))
    await settle(() => fx.data.spaces[0].info.name === 'Daily notes', 'the new name')
    expect(JSON.parse(calls(fx, 'PATCH').at(-1)!.body!)).toEqual({ name: 'Daily notes' })
    await settle(() => text().includes('Daily notes'), 'the sidebar')
  })
})

describe('removing', () => {
  it('keeps the files of a folder of the person, and has no box to delete them', async () => {
    const fx = await boot({ path: '/s/01FSRESEAR' })
    await openMenu(t.spaces.removeFromApp)
    await click(item(t.spaces.removeFromApp))
    await settle(() => dialog() !== null, 'the dialog')
    expect(dialog()!.textContent).toContain(t.spaces.removeKeeps)
    expect(dialog()!.querySelector('[data-slot="space-path"]')!.textContent).toBe('/home/demo/research')
    expect(dialog()!.querySelector('[data-slot="space-path"]')!.getAttribute('title')).toBe('/home/demo/research')
    expect(checkbox(t.spaces.deleteFiles)).toBeUndefined()
    await click(button(t.spaces.remove))
    await settle(() => fx.data.spaces.length === 1, 'the space is gone')
    expect(calls(fx, 'DELETE').at(-1)!.url).toBe('/api/spaces/01FSRESEAR')
    // The space in use was the one removed: the app goes to the one left.
    await settle(() => where() === '/s/default', 'the other space')
  })

  it('deletes the files of a space the engine made only when asked, and the name is typed', async () => {
    const fx = await boot({
      scene: (d) => {
        d.spaces.push(
          emptySpace({
            id: '01FSMADE001',
            name: 'Scratch',
            path: `${LOCAL_DATA_DIR}/spaces/01FSMADE001`,
            managed: true,
          }),
        )
      },
      path: '/s/01FSMADE001',
    })
    await openMenu(t.spaces.removeFromApp)
    await click(item(t.spaces.removeFromApp))
    await settle(() => checkbox(t.spaces.deleteFiles) !== undefined, 'the box')
    expect(checkbox(t.spaces.deleteFiles)!.checked).toBe(false)
    // No name to type until the box is ticked.
    expect(field(t.spaces.typeToConfirm('Scratch'))).toBeUndefined()
    await click(checkbox(t.spaces.deleteFiles))
    await settle(() => field(t.spaces.typeToConfirm('Scratch')) !== undefined, 'the name field')
    expect(button(t.spaces.remove)!.disabled).toBe(true)
    await type(field(t.spaces.typeToConfirm('Scratch')), 'scratch')
    expect(button(t.spaces.remove)!.disabled).toBe(true)
    await type(field(t.spaces.typeToConfirm('Scratch')), 'Scratch')
    expect(button(t.spaces.remove)!.disabled).toBe(false)
    await click(button(t.spaces.remove))
    await settle(() => !fx.data.spaces.some((s) => s.info.id === '01FSMADE001'), 'the space is gone')
    expect(calls(fx, 'DELETE').at(-1)!.url).toBe('/api/spaces/01FSMADE001?files=delete')
  })

  it('removes a space of the engine without deleting when the box stays empty', async () => {
    const fx = await boot({
      scene: (d) => {
        d.spaces.push(
          emptySpace({
            id: '01FSMADE001',
            name: 'Scratch',
            path: `${LOCAL_DATA_DIR}/spaces/01FSMADE001`,
            managed: true,
          }),
        )
      },
      path: '/s/01FSMADE001',
    })
    await openMenu(t.spaces.removeFromApp)
    await click(item(t.spaces.removeFromApp))
    await settle(() => checkbox(t.spaces.deleteFiles) !== undefined, 'the box')
    await click(button(t.spaces.remove))
    await settle(() => !fx.data.spaces.some((s) => s.info.id === '01FSMADE001'), 'the space is gone')
    expect(calls(fx, 'DELETE').at(-1)!.url).toBe('/api/spaces/01FSMADE001')
  })

  it('shows the engine’s refusals in the page’s own words, and keeps the space', async () => {
    const fx = await boot({ path: '/s/01FSRESEAR' })
    await openMenu(t.spaces.removeFromApp)
    await click(item(t.spaces.removeFromApp))
    await settle(() => button(t.spaces.remove) !== undefined, 'the dialog')
    fx.fail('DELETE', '/api/spaces/01FSRESEAR', 409, { code: 'in_use' }, { times: 1 })
    await click(button(t.spaces.remove))
    await settle(() => dialog()!.querySelector('[role="alert"]') !== null, 'the refusal')
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toBe(apiErrorText('in_use', {}))
    fx.fail('DELETE', '/api/spaces/01FSRESEAR', 409, { code: 'external_path' }, { times: 1 })
    await click(button(t.spaces.remove))
    await settle(
      () => dialog()!.querySelector('[role="alert"]')!.textContent === apiErrorText('external_path', {}),
      'the second refusal',
    )
    expect(fx.data.spaces).toHaveLength(2)
  })
})

describe('removing, with the answer still on its way', () => {
  // Holds back the removal; what is returned lets it be answered.
  function holdRemoval() {
    const real = globalThis.fetch
    let letGo!: () => void
    const held = new Promise<void>((r) => (letGo = r))
    globalThis.fetch = async (input, init) => {
      if (init?.method === 'DELETE') await held
      return real(input, init)
    }
    return () => act(async () => letGo())
  }
  const go = (path: string) =>
    act(async () => {
      window.history.pushState({}, '', path)
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
  // By what only it has: the guide of a first visit is a dialog too.
  const closed = () => document.querySelector('[data-slot="space-path"]') === null
  const later = () => act(async () => void (await new Promise((r) => setTimeout(r, 100))))
  async function confirm() {
    const fx = await boot({ path: '/s/01FSRESEAR' })
    await openMenu(t.spaces.removeFromApp)
    await click(item(t.spaces.removeFromApp))
    await settle(() => button(t.spaces.remove) !== undefined, 'the dialog')
    const answer = holdRemoval()
    await click(button(t.spaces.remove))
    return { fx, answer }
  }
  const left = async (fx: FixtureServer) => {
    await settle(() => fx.data.spaces.length === 1, 'the space is gone')
    await settle(() => where() === '/s/default', 'the space left')
    await later()
    expect(text()).not.toContain(t.editor.spaceMissing)
  }

  it('goes to the space left when the dialog was closed by Esc', async () => {
    const { fx, answer } = await confirm()
    await press(document.activeElement ?? document.body, 'Escape')
    await settle(closed, 'the dialog closed')
    await answer()
    await left(fx)
  })

  it('goes to the space left when the dialog was canceled', async () => {
    const { fx, answer } = await confirm()
    await click(button(t.spaces.cancel))
    await settle(closed, 'the dialog closed')
    await answer()
    await left(fx)
  })

  it('goes to the space left after the person went to another and came back', async () => {
    const { fx, answer } = await confirm()
    await go('/s/default')
    await go('/s/01FSRESEAR')
    await answer()
    await left(fx)
  })

  it('leaves the person in the other space they have gone to', async () => {
    const { fx, answer } = await confirm()
    await go('/s/default/recent')
    await answer()
    await settle(() => fx.data.spaces.length === 1, 'the space is gone')
    await later()
    expect(where()).toBe('/s/default/recent')
  })

  it('leaves the settings of another space open, though the page behind them is of the removed one', async () => {
    const { fx, answer } = await confirm()
    await go('/settings/general?space=default')
    await answer()
    await settle(() => fx.data.spaces.length === 1, 'the space is gone')
    await later()
    expect(where()).toMatch(/^\/settings\/general/)
  })

  it('leaves the settings of the removed space', async () => {
    const { fx, answer } = await confirm()
    await go('/settings/general?space=01FSRESEAR')
    await answer()
    await left(fx)
  })

  it('leaves the space removed from "Me" when the person has opened it since', async () => {
    setWidth(375)
    localStorage.setItem('pb.space', '01FSRESEAR')
    const fx = await boot({ path: '/me' })
    const more = () =>
      document.querySelector<HTMLElement>(
        `[data-slot="me-page"] button[aria-label="${t.fmt.labeled(t.spaces.current, 'Research')}"]`,
      )
    await settle(() => more() !== null, 'the menu of the space')
    await click(more())
    await settle(() => item(t.spaces.removeFromApp) !== undefined, 'the menu item')
    await click(item(t.spaces.removeFromApp))
    await settle(() => button(t.spaces.remove) !== undefined, 'the dialog')
    const answer = holdRemoval()
    await click(button(t.spaces.remove))
    await click(button(t.spaces.cancel))
    await settle(closed, 'the dialog closed')
    // By its own row.
    await click(document.querySelector('[data-slot="me-page"] a[href="/s/01FSRESEAR/"]'))
    await settle(() => document.querySelector('[data-slot="me-page"]') === null, 'its home')
    await answer()
    await left(fx)
  })

  it('leaves the person who went on from "Me" where they are', async () => {
    setWidth(375)
    // "Me" has no space in its address: it is of the one used last.
    localStorage.setItem('pb.space', '01FSRESEAR')
    const fx = await boot({ path: '/me' })
    const more = () =>
      document.querySelector<HTMLElement>(
        `[data-slot="me-page"] button[aria-label="${t.fmt.labeled(t.spaces.current, 'Research')}"]`,
      )
    await settle(() => more() !== null, 'the menu of the space')
    await click(more())
    await settle(() => item(t.spaces.removeFromApp) !== undefined, 'the menu item')
    await click(item(t.spaces.removeFromApp))
    await settle(() => button(t.spaces.remove) !== undefined, 'the dialog')
    const answer = holdRemoval()
    await click(button(t.spaces.remove))
    // By the other space's own row.
    await click(document.querySelector('[data-slot="me-page"] a[href="/s/default/"]'))
    await settle(() => document.querySelector('[data-slot="me-page"]') === null, 'the other space')
    // A page of it that is not its home, where leaving the removed space would go.
    await go('/s/default/recent')
    await answer()
    await settle(() => fx.data.spaces.length === 1, 'the space is gone')
    await later()
    expect(where()).toBe('/s/default/recent')
  })
})

describe('no space at all', () => {
  it('asks for a first one instead of saying the page is missing, and opens it when it is made', async () => {
    const fx = await boot({
      scene: (d) => {
        d.spaces.length = 0
      },
    })
    await settle(() => text().includes(t.spaces.emptyTitle), 'the first-space page')
    expect(text()).not.toContain(t.editor.spaceMissing)
    await click(
      [...document.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent === t.spaces.emptyAction),
    )
    await settle(() => field(t.spaces.nameLabel) !== undefined, 'the form')
    await type(field(t.spaces.nameLabel), 'First')
    await click(button(t.spaces.create))
    await settle(() => where().startsWith('/s/'), 'the new space')
    expect(fx.data.spaces[0].info).toMatchObject({ name: 'First', personal: true })
  })

  it('is the not-found page in accounts mode, as before', async () => {
    const fx = createFixtureServer({
      now: () => Date.now(),
      mode: 'accounts',
      data: (d) => void (d.spaces.length = 0),
    })
    globalThis.fetch = fixtureFetch(fx)
    await globalThis.fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'admin', password: 'admin123' }),
    })
    window.history.pushState({}, '', '/')
    const { default: App } = await import('@/App')
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    await act(async () => root!.render(<App />))
    await settle(() => text().includes(t.editor.spaceMissing), 'the not-found page')
    expect(text()).not.toContain(t.spaces.emptyTitle)
  })
})

// jsdom has no layout, so a width cannot be measured here: what is checked is what keeps a phone and a tablet from
// overflowing (the box fits the window and scrolls inside it, long paths break, the buttons stack and are tall for a
// finger). The real overflow is looked at in a browser (see the pull request).
describe.each([375, 768])('at %i px', (width) => {
  const LONG = '/home/demo/' + 'a-long-folder-name/'.repeat(10) + 'notes'
  // The app at this width on the space with a long path; a phone shows the sidebar as a sheet, opened by its button.
  const shown = async () => {
    setWidth(width)
    await boot({
      scene: (d) => void d.spaces.push(emptySpace({ id: '01FSLONGPATH', name: 'Long', path: LONG })),
      // (On a phone the space's home has its capsule where the drawer's button is.)
      path: width < 768 ? '/s/01FSLONGPATH/recent' : '/s/01FSLONGPATH',
    })
    if (width < 768) {
      const toggle = () => document.querySelector(`button[aria-label="${t.nav.toggleSidebar}"]`)
      await settle(() => toggle() !== null, 'the toggle')
      await click(toggle())
    }
  }

  it('shows the new-space form inside the window, with the folder field and buttons that wrap', async () => {
    await shown()
    await openMenu(t.spaces.new)
    await click(item(t.spaces.new))
    await settle(() => checkbox(t.spaces.useFolder) !== undefined, 'the form')
    await click(checkbox(t.spaces.useFolder))
    await settle(() => field(t.spaces.pathLabel) !== undefined, 'the path field')
    const box = dialog()!
    expect(box.className).toContain('max-w-[calc(100%-2rem)]')
    // The fields scroll, between the title and the buttons.
    expect(box.querySelector('[data-slot="dialog-body"]')!.className).toContain('overflow-y-auto')
    // A long path is typed into a field that scrolls inside itself; the form cannot grow past the box.
    await type(field(t.spaces.pathLabel), LONG)
    expect(box.querySelector('form')!.className).toContain('min-w-0')
    const footer = box.querySelector('[data-slot="dialog-footer"]')!
    expect(footer.className).toContain('dialog-foot')
    for (const b of footer.querySelectorAll('button')) expectCompactHit(b)
    expect(checkbox(t.spaces.useFolder)!.closest('label')!.className).toContain('pointer-coarse:min-h-11')
  })

  it('shows the removal with a long path that breaks and is whole in its title, and tall buttons', async () => {
    await shown()
    await openMenu(t.spaces.removeFromApp)
    // The rows of the menu are tall enough for a finger.
    expect(item(t.spaces.removeFromApp)!.className).toContain('pointer-coarse:min-h-11')
    await click(item(t.spaces.removeFromApp))
    await settle(() => dialog()?.querySelector('[data-slot="space-path"]') != null, 'the dialog')
    const p = dialog()!.querySelector('[data-slot="space-path"]')!
    expect(p.className).toContain('break-all')
    expect(p.getAttribute('title')).toBe(LONG)
    expect(dialog()!.className).toContain('max-w-[calc(100%-2rem)]')
    for (const b of dialog()!.querySelectorAll('[data-slot="dialog-footer"] button')) expectCompactHit(b)
  })

  it('shows the page that asks for a first space', async () => {
    setWidth(width)
    await boot({ scene: (d) => void (d.spaces.length = 0) })
    await settle(() => text().includes(t.spaces.emptyTitle), 'the page')
    const page = document.querySelector('h1')!.parentElement!
    expect(page.className).toContain('max-w-md')
    expectCompactHit(page.querySelector('button'))
  })
})
