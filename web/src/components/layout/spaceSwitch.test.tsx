// @vitest-environment jsdom
import { act, Fragment, useEffect, useRef } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes, useNavigate, type NavigateFunction } from 'react-router'
import { toast } from 'sonner'
import { emptySpace } from '@/api/fixtures/data/model'
import { useRouteSpace, useSpaceId } from '@/api/hooks'
import { FileOpsProvider, useFileOps, type FileOps } from '@/components/files/FileOps'
import { AppSidebar } from '@/components/layout/AppSidebar'
import { QuickCaptureProvider, useQuickCapture } from '@/components/layout/QuickCapture'
import { SpaceGate } from '@/components/layout/SpaceGate'
import { useSpaceActions, type SpaceAction } from '@/components/layout/useSpaceActions'
import { useSpaceState } from '@/components/layout/useSpaceState'
import { SearchDialogProvider } from '@/components/search/SearchDialog'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { SidebarProvider } from '@/components/ui/sidebar'
import { t } from '@/i18n'
import type { FileItem } from '@/lib/folders'
import {
  byLabel,
  click,
  installDomShims,
  locationText,
  mount,
  press,
  settle,
  type,
  type FxMounted,
} from '@/testing/harness'
import { sender } from '@/testing/listKit'

// What is mounted above the space's pages (the sidebar, the dialogs, the search, the quick note) stays through a change of
// space. Nothing of the space before is left there to be shown or confirmed, and what was already sent stays its own.

beforeAll(() => {
  installDomShims()
  URL.createObjectURL ??= () => 'blob:thumb'
  URL.revokeObjectURL ??= () => {}
})
// The toasts of a test are not those of the next.
beforeEach(() => {
  localStorage.clear()
  toast.dismiss()
})
let m: FxMounted | undefined
afterEach(async () => {
  exitGhostSwitch.off = true
  await m?.unmount()
  m = undefined
})

const A = '01SPACEAAA'
const B = '01SPACEBBB'
let nav: NavigateFunction
let ops: FileOps
let note: () => void
let actions: SpaceAction[]
function Grab() {
  const navigate = useNavigate()
  const files = useFileOps()!
  const capture = useQuickCapture()
  const space = useSpaceActions()
  useEffect(() => {
    nav = navigate
    ops = files
    note = capture.open
    actions = space.actions
  })
  return space.dialogs
}
const go = (to: string | number) => act(async () => void (typeof to === 'number' ? nav(to) : nav(to)))
const wait = (ms = 200) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
const shell = (
  <SidebarProvider>
    <QuickCaptureProvider>
      <SearchDialogProvider>
        <FileOpsProvider>
          <Grab />
          <AppSidebar />
          <Routes>
            <Route path="/s/:space" element={<SpaceGate />}>
              <Route path="*" element={<p>page</p>} />
              <Route index element={<p>home</p>} />
            </Route>
            <Route path="*" element={<p>no space in the address</p>} />
          </Routes>
        </FileOpsProvider>
      </SearchDialogProvider>
    </QuickCaptureProvider>
  </SidebarProvider>
)

let ids: Record<string, string[]> = {}
let hold: { match: (method: string, url: string) => boolean; until: Promise<void> } | null = null
// Holds the requests that match; the function returned lets them go.
function holding(match: (method: string, url: string) => boolean) {
  let letGo!: () => void
  hold = { match, until: new Promise<void>((r) => (letGo = r)) }
  return async () => {
    await act(async () => letGo())
    await wait()
  }
}
const sent = (method: string, part: string) =>
  settle(() => m!.requests.some((r) => r.method === method && r.url.includes(part)), `${method} ${part}`)

// Both spaces hold the same names, and both are read once; then the person is in A, one step from B.
async function open() {
  ids = {}
  hold = null
  m = await mount(shell, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      empty: true,
      data: (d) => {
        for (const [id, name] of [
          [A, 'Alpha'],
          [B, 'Bravo'],
        ]) {
          const space = emptySpace({ id, name })
          space.templates.push({ name: 'diary', path: '.petalbook/templates/diary.md', rev: 'r', meta: {}, body: '' })
          d.spaces.push(space)
        }
      },
    },
    delay: (method, url) => (hold?.match(method, url) ? hold.until : 0),
    entries: (fx) => {
      for (const s of [A, B]) {
        const send = sender(fx, s)
        send('POST', '/folders', { path: 'docs' })
        ids[s] = ['one', 'two'].map(
          (title) =>
            (
              send('POST', '/pages', { folder: 'docs', meta: { title: `${s} ${title}`, tags: ['red'] }, body: 'x' })
                .body as { id: string }
            ).id,
        )
      }
      for (const id of ids[A]) sender(fx, A)('POST', '/favorites', { kind: 'page', target: id })
      return [`/s/${B}`]
    },
  })
  await settle(() => document.body.textContent!.includes('docs') && !!byLabel(t.nav.tags), 'B')
  await wait()
  await go(`/s/${A}`)
  await settle(() => locationText() === `/s/${A}` && document.querySelectorAll('[data-favorite]').length === 2, 'A')
  await wait()
}

const writes = (from: number) =>
  m!.requests
    .slice(from)
    .filter((r) => r.method !== 'GET')
    .map((r) => `${r.method} ${r.url}`)
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"],[role="alertdialog"]')
const opened = () => settle(() => dialog() !== null, 'the dialog')
const box = () => document.querySelector<HTMLTextAreaElement>('[role="dialog"] textarea')
const menuItems = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
const pill = () => [...byLabel(t.nav.tags)!.querySelectorAll('a')].find((a) => a.textContent!.includes('red'))!
async function tagMenu() {
  await act(
    async () =>
      void pill().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })),
  )
  await settle(() => menuItems().length > 0, 'the menu of the tag')
}

// Goes to B with what was opened in A on screen: it goes, sends nothing, and is not there again back in A.
async function switchAway() {
  const from = m!.requests.length
  await go(`/s/${B}`)
  await wait()
  expect(dialog()).toBeNull()
  await go(`/s/${A}`)
  await wait()
  expect(dialog()).toBeNull()
  expect(writes(from)).toEqual([])
}

describe('a dialog belongs to the space it was opened in', () => {
  const folder: FileItem = { kind: 'folder', path: 'docs' }
  const pages = (): FileItem[] => [{ kind: 'page', id: ids[A][0], folder: 'docs', label: 'one' }]
  // Every function of FileOps is in one of the two: one that opens a dialog and is added later does not compile, and
  // fails here, until it is listed and so held to the rule.
  const opens = {
    newPage: () => void ops.newPage('docs'),
    newFolder: () => ops.newFolder('docs'),
    rename: () => ops.rename('docs'),
    setType: () => ops.setType('docs'),
    setTemplate: () => ops.setTemplate('docs'),
    exportFolder: () => ops.exportFolder('docs'),
    setStyle: () => ops.setStyle(folder),
    chooseMove: () => ops.chooseMove([folder]),
    chooseSetField: () => ops.chooseSetField(pages(), undefined),
    chooseTags: () => ops.chooseTags(pages()),
    confirmDelete: () => ops.confirmDelete([folder]),
  }
  const others: Record<Exclude<keyof FileOps, keyof typeof opens | 'index' | 'ready' | 'spaceName'>, true> = {
    open: true,
    openInNewTab: true,
    copyPage: true,
    moveTo: true,
    renameFolder: true,
  }

  it('knows every action of the file operations', async () => {
    await open()
    const functions = Object.entries(ops).flatMap(([name, v]) => (typeof v === 'function' ? [name] : []))
    expect(functions.sort()).toEqual([...Object.keys(opens), ...Object.keys(others)].sort())
  })

  it.each(Object.keys(opens) as (keyof typeof opens)[])('file operations, %s: closed by a switch', async (name) => {
    await open()
    await act(async () => opens[name]())
    await opened()
    await switchAway()
  })

  it('space menu, every dialog it opens: closed by a switch', async () => {
    await open()
    const keys = actions.map((a) => a.key)
    let dialogs = 0
    for (const key of keys) {
      // The settings are a route, not a dialog over the shell.
      if (key === 'settings') continue
      await act(async () => actions.find((a) => a.key === key)!.run())
      await opened()
      dialogs++
      await switchAway()
    }
    expect(dialogs).toBeGreaterThanOrEqual(3)
  })

  it('space menu, the settings: the address names the space, for a new tab or a reload', async () => {
    await open()
    await act(async () => actions.find((a) => a.key === 'settings')!.run())
    await settle(() => locationText() === `/settings/general?space=${A}`, 'the settings of A')
  })

  it('tag menu, every dialog it opens: closed by a switch', async () => {
    await open()
    await tagMenu()
    const count = menuItems().length
    await press(document.activeElement ?? document.body, 'Escape')
    let dialogs = 0
    for (let i = 0; i < count; i++) {
      await tagMenu()
      await click(menuItems()[i])
      await wait(50)
      if (!dialog()) continue
      dialogs++
      await switchAway()
    }
    // Custom color, rename, merge and delete.
    expect(dialogs).toBeGreaterThanOrEqual(4)
  })

  it('tag menu: closed by a switch', async () => {
    await open()
    await tagMenu()
    await go(`/s/${B}`)
    await wait()
    expect(menuItems()).toEqual([])
  })

  it('search: closed by a switch, with the results of the space before', async () => {
    await open()
    await press(document.body, 'k', { ctrlKey: true })
    await settle(() => document.querySelector('[id^="search-option-"]') !== null, 'the results')
    await switchAway()
    expect(document.querySelector('[id^="search-option-"]')).toBeNull()
  })

  it('quick note: closed by a switch, and the text stays with its space', async () => {
    await open()
    await act(async () => note())
    await settle(() => box() !== null, 'the box')
    await type(box()!, 'for Alpha')
    await switchAway()
    await go(`/s/${B}`)
    await act(async () => note())
    await settle(() => box() !== null, 'the box in B')
    expect(box()!.value).toBe('')
    await press(box()!, 'Escape')
    await go(`/s/${A}`)
    await act(async () => note())
    await settle(() => box() !== null, 'the box in A')
    expect(box()!.value).toBe('for Alpha')
  })

  it('quick note: its text is still drawn while it closes', async () => {
    await open()
    await act(async () => note())
    await settle(() => box() !== null, 'the box')
    await type(box()!, 'for Alpha')
    exitGhostSwitch.off = false
    await act(async () => void nav(`/s/${B}`))
    expect(document.querySelector<HTMLTextAreaElement>('[data-exit-ghost] textarea')?.value).toBe('for Alpha')
  })
})

describe('what was begun in one space stays its own', () => {
  it('new page: a switch while the templates are read makes nothing', async () => {
    await open()
    const letGo = holding((_me, u) => u.includes(`${A}/templates`))
    const from = m!.requests.length
    await act(async () => void ops.newPage('docs'))
    await go(`/s/${B}`)
    await wait()
    await letGo()
    expect(writes(from)).toEqual([])
    expect(dialog()).toBeNull()
    expect(locationText()).toBe(`/s/${B}`)
  })

  it('new page: nor where the space has no templates', async () => {
    await open()
    for (const s of m!.fx.data.spaces) s.templates = []
    const letGo = holding((_me, u) => u.includes(`${A}/templates`))
    const from = m!.requests.length
    await act(async () => void ops.newPage('docs'))
    await go(`/s/${B}`)
    await wait()
    await letGo()
    expect(writes(from)).toEqual([])
    expect(locationText()).toBe(`/s/${B}`)
  })

  it('new space: made after a switch, the person is told and stays', async () => {
    await open()
    const letGo = holding((me, u) => me === 'POST' && u.endsWith('/api/spaces'))
    await act(async () => actions.find((a) => a.key === 'new')!.run())
    await opened()
    await type(dialog()!.querySelector<HTMLInputElement>('input')!, 'Gamma')
    await click(dialog()!.querySelector('button[type="submit"]'))
    await sent('POST', '/api/spaces')
    await go(`/s/${B}`)
    await wait()
    await letGo()
    expect(locationText()).toBe(`/s/${B}`)
    expect(document.body.textContent).toContain(t.spaces.made('Gamma'))
  })

  it('new page: made after a switch, the person is not taken back', async () => {
    await open()
    const letGo = holding((me, u) => me === 'POST' && u.endsWith('/pages'))
    await act(async () => ops.newPage('docs'))
    await opened()
    await click(dialog()!.querySelector('button[type="submit"]'))
    await sent('POST', `${A}/pages`)
    await go(`/s/${B}`)
    await wait()
    await letGo()
    expect(locationText()).toBe(`/s/${B}`)
  })

  it('delete: ending after a switch leaves the dialog opened since', async () => {
    await open()
    const letGo = holding((me) => me === 'DELETE')
    await act(async () => ops.confirmDelete([{ kind: 'folder', path: 'docs' }]))
    await opened()
    await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === t.manage.deleteConfirm))
    await sent('DELETE', `${A}/folders`)
    await go(`/s/${B}`)
    await wait()
    await act(async () => ops.newFolder(''))
    await opened()
    await letGo()
    expect(dialog()).not.toBeNull()
  })

  it('move folder: finished after a switch, the person stays where they are', async () => {
    await open()
    const letGo = holding((me, u) => me !== 'GET' && u.includes('/folders'))
    await act(async () => void ops.renameFolder('docs', 'papers'))
    await go(`/s/${B}/f/docs`)
    await wait()
    await letGo()
    expect(locationText()).toBe(`/s/${B}/f/docs`)
  })

  it('undo of a move, pressed after the tree was mounted anew for another organization, moves nobody', async () => {
    let tree!: FileOps
    function Ops() {
      const files = useFileOps()!
      const navigate = useNavigate()
      useEffect(() => {
        tree = files
        nav = navigate
      })
      return null
    }
    // One tree for each organization, as TenantProvider has it.
    function Tree() {
      return (
        <Fragment key={useRouteSpace() ?? ''}>
          <FileOpsProvider>
            <Ops />
          </FileOpsProvider>
        </Fragment>
      )
    }
    m = await mount(
      <SidebarProvider>
        <Tree />
      </SidebarProvider>,
      {
        signIn: true,
        fixtures: {
          mode: 'accounts',
          empty: true,
          data: (d) => void d.spaces.push(emptySpace({ id: A, name: 'Alpha' }), emptySpace({ id: B, name: 'Bravo' })),
        },
        entries: (fx) => {
          for (const path of ['docs', 'old']) sender(fx, A)('POST', '/folders', { path })
          return [`/s/${A}/f/docs`]
        },
      },
    )
    await settle(() => tree.ready, 'the folders')
    await act(async () => void (await tree.moveTo([{ kind: 'folder', path: 'docs' }], 'old')))
    const undo = () => [...document.querySelectorAll('button')].find((b) => b.textContent === t.manage.undo)
    await settle(() => undo() !== undefined, 'the toast')
    await go(`/s/${B}`)
    await wait()
    // Not `click`: the toast captures the pointer, which jsdom cannot.
    await act(async () => undo()!.click())
    await wait()
    expect(locationText()).toBe(`/s/${B}`)
  })

  const up = '[data-slot="sidebar-favorites"] [data-favorite]:nth-of-type(2) button[data-sort-move="-1"]'

  it('favorites: an order answered after a switch stays in its space', async () => {
    await open()
    const letGo = holding((me, u) => me === 'PUT' && u.includes('/favorites'))
    await click(document.querySelector(up))
    await sent('PUT', `${A}/favorites`)
    await go(`/s/${B}`)
    await settle(() => document.querySelectorAll('[data-favorite]').length === 0, 'none in B')
    await letGo()
    expect(document.querySelectorAll('[data-favorite]').length).toBe(0)
  })

  it('favorites: an order refused after a switch is told, and puts nothing in the other space', async () => {
    await open()
    const letGo = holding((me, u) => me === 'PUT' && u.includes('/favorites'))
    m!.fx.fail('PUT', '/api/spaces/:space/favorites/order', 500, { code: 'internal' })
    await click(document.querySelector(up))
    await sent('PUT', `${A}/favorites`)
    await go(`/s/${B}`)
    await wait()
    let seen = 0
    const watch = m!.qc.getQueryCache().subscribe(() => {
      seen = Math.max(seen, m!.qc.getQueryData<{ items: unknown[] }>(['space', B, 'favorites'])?.items.length ?? 0)
    })
    await letGo()
    watch()
    expect(seen).toBe(0)
    expect(document.body.textContent).toContain(t.fav.reorderFailed)
  })

  const color = (s: string) => m!.qc.getQueryData<{ tags: { color?: string }[] }>(['space', s, 'tags'])!.tags[0].color

  it('tag color: answered after a switch, painted only in its space', async () => {
    await open()
    const letGo = holding((me, u) => me !== 'GET' && u.includes('/tags'))
    await tagMenu()
    await click(menuItems()[0])
    await go(`/s/${B}`)
    await wait()
    await letGo()
    expect(color(B)).toBeUndefined()
    expect(color(A)).toBeDefined()
  })

  it('tag color: refused after a switch, the person is told', async () => {
    await open()
    const letGo = holding((me, u) => me !== 'GET' && u.includes('/tags'))
    m!.fx.fail('PUT', '/api/spaces/:space/tags/:tag', 500, { code: 'internal' })
    await tagMenu()
    await click(menuItems()[0])
    await go(`/s/${B}`)
    await wait()
    await letGo()
    expect(document.body.textContent).toContain(t.tagColor.failed)
  })

  it('create page: the listing of the space it was made in is read again', async () => {
    await open()
    const letGo = holding((me, u) => me === 'POST' && u.endsWith('/pages'))
    await act(async () => note())
    await settle(() => box() !== null, 'the box')
    await type(box()!, 'for Alpha')
    await press(box()!, 'Enter', { ctrlKey: true })
    await sent('POST', `${A}/pages`)
    await go(`/s/${B}`)
    await wait()
    await letGo()
    expect(m!.qc.getQueryState(['space', A, 'tree'])?.isInvalidated).toBe(true)
  })

  it('quick note: a picture that fails after a switch is told', async () => {
    await open()
    const letGo = holding((me, u) => me === 'POST' && u.endsWith('/pages'))
    m!.fx.fail('POST', '/api/spaces/:space/pages/:id/assets', 500, { code: 'internal' })
    await act(async () => note())
    await settle(() => box() !== null, 'the box')
    const input = document.querySelector<HTMLInputElement>('[data-testid="capture-file"]')!
    Object.defineProperty(input, 'files', {
      value: [new File(['x'], 'shot.png', { type: 'image/png' })],
      configurable: true,
    })
    await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })))
    await press(box()!, 'Enter', { ctrlKey: true })
    await sent('POST', `${A}/pages`)
    await go(`/s/${B}`)
    await wait()
    await letGo()
    await settle(() => document.body.textContent!.includes('shot.png'), 'the failure')
  })
})

const submit = () => click(dialog()!.querySelector('button[type="submit"]'))
async function openNote() {
  await act(async () => note())
  await settle(() => box() !== null, 'the box')
}
async function openTagRename(to: string) {
  await tagMenu()
  await click(menuItems().find((i) => i.textContent!.includes(t.tags.rename))!)
  await opened()
  await type(dialog()!.querySelector<HTMLInputElement>('#tag-rename-name')!, to)
}
async function openNewFolder(name: string) {
  await act(async () => ops.newFolder(''))
  await opened()
  await type(dialog()!.querySelector<HTMLInputElement>('#new-folder-name')!, name)
}

// Sends what a dialog is for.
const sends = {
  'quick note': {
    path: '/pages',
    url: '/pages',
    code: 'internal',
    failed: t.capture.failed,
    send: async () => {
      await openNote()
      await type(box()!, 'for Alpha')
      await press(box()!, 'Enter', { ctrlKey: true })
    },
  },
  'new folder': {
    path: '/folders',
    url: '/folders',
    code: 'exists',
    failed: t.folder.failed,
    send: async () => {
      await openNewFolder('new')
      await submit()
    },
  },
  'tag rename': {
    path: '/tags/rename',
    url: '/tags/rename',
    code: 'internal',
    failed: t.tags.failed,
    send: async () => {
      await openTagRename('blue')
      await submit()
    },
  },
  'folder rename': {
    path: '/folders/move',
    url: '/folders',
    code: 'exists',
    failed: t.manage.renameFailed,
    send: async () => {
      await act(async () => ops.rename('docs'))
      await opened()
      await type(dialog()!.querySelector<HTMLInputElement>('#rename-folder-name')!, 'papers')
      await submit()
    },
  },
}

// Off the space addresses the space is this tab's choice: the one other tabs write does not reach what is open here.
describe('a dialog opened where the address has no space', () => {
  it.each(['quick note', 'new folder', 'tag rename'] as const)(
    '%s: goes to the space it was opened in, though another tab opens one',
    async (name) => {
      await open()
      await go('/drop')
      await wait()
      const from = m!.requests.length
      if (name === 'quick note') await openNote()
      else if (name === 'new folder') await openNewFolder('')
      else await openTagRename('')
      // Another tab opens a space (hooks.ts rememberSpace) before anything is typed.
      localStorage.setItem('pb.space', B)
      if (name === 'quick note') {
        await type(box()!, 'for Alpha')
        await press(box()!, 'Enter', { ctrlKey: true })
      } else {
        const id = name === 'new folder' ? '#new-folder-name' : '#tag-rename-name'
        await type(dialog()!.querySelector<HTMLInputElement>(id)!, name === 'new folder' ? 'new' : 'blue')
        await submit()
      }
      await sent('POST', sends[name].url)
      await wait()
      expect(writes(from)).toEqual([`POST /api/spaces/${A}${sends[name].url}`])
    },
  )
})

describe('a refusal that comes after a switch', () => {
  it.each(Object.keys(sends) as (keyof typeof sends)[])('%s: is told', async (name) => {
    await open()
    const letGo = holding((me, u) => me !== 'GET' && u.includes(sends[name].url))
    const { path, code } = sends[name]
    m!.fx.fail('POST', `/api/spaces/:space${path}`, code === 'exists' ? 409 : 500, { code })
    const from = m!.requests.length
    await sends[name].send()
    await settle(() => writes(from).length > 0, 'the request')
    await go(`/s/${B}`)
    await wait()
    await letGo()
    expect(document.body.textContent).toContain(t.fmt.labeled(sends[name].failed, ''))
    expect(dialog()).toBeNull()
  })

  it('tag rename that succeeds says so, and moves nobody', async () => {
    await open()
    const letGo = holding((me, u) => me === 'POST' && u.endsWith('/tags/rename'))
    await go(`/s/${A}/tags/red`)
    await openTagRename('blue')
    await submit()
    await sent('POST', `${A}/tags/rename`)
    await go(`/s/${B}`)
    await wait()
    await letGo()
    await settle(() => document.body.textContent!.includes(t.tags.renamed('red', 'blue', 2)), 'the toast')
    expect(locationText()).toBe(`/s/${B}`)
  })
})

describe('the quick note being sent', () => {
  it('a save that ends late does not close the box opened since', async () => {
    await open()
    const letGo = holding((me, u) => me === 'POST' && u.endsWith('/pages'))
    await openNote()
    await type(box()!, 'for Alpha')
    await press(box()!, 'Enter', { ctrlKey: true })
    await sent('POST', `${A}/pages`)
    await go(`/s/${B}`)
    await wait()
    await openNote()
    await letGo()
    expect(box()).not.toBeNull()
  })

  it('is not offered again in its space while on its way', async () => {
    await open()
    const letGo = holding((me, u) => me === 'POST' && u.endsWith('/pages'))
    await openNote()
    await type(box()!, 'for Alpha')
    await press(box()!, 'Enter', { ctrlKey: true })
    await sent('POST', `${A}/pages`)
    await go(`/s/${B}`)
    await wait()
    await go(`/s/${A}`)
    await wait()
    await act(async () => note())
    await wait()
    expect(box()).toBeNull()
    await letGo()
    await openNote()
    expect(box()!.value).toBe('')
  })
})

it('tag menu: keeps what it showed while it closes', async () => {
  await open()
  await tagMenu()
  await click(menuItems()[0])
  await wait()
  await tagMenu()
  const item = menuItems()[0]
  expect(item.getAttribute('aria-current')).toBe('true')
  // jsdom has no animations: one that does not end keeps the closing menu drawn.
  const real = Element.prototype.getAnimations
  Element.prototype.getAnimations = () => [
    { finished: new Promise<Animation>(() => {}), playState: 'running', pending: false } as unknown as Animation,
  ]
  try {
    await go(`/s/${B}`)
    await wait()
    expect(item.isConnected).toBe(true)
    expect(item.getAttribute('aria-current')).toBe('true')
    // What is still drawn does nothing any more: neither a write nor a dialog in the space now shown.
    const sent = m!.requests.filter((r) => r.method !== 'GET').length
    for (const i of menuItems()) await click(i)
    await wait()
    expect(m!.requests.filter((r) => r.method !== 'GET')).toHaveLength(sent)
    expect(dialog()).toBeNull()
  } finally {
    Element.prototype.getAnimations = real
  }
})

it('what was opened before the space was known stays, in the first space there is', async () => {
  let release!: () => void
  const listed = new Promise<void>((r) => (release = r))
  let held: string | null = null
  let shown = ''
  function Held() {
    const [value, set] = useSpaceState<string>()
    const space = useSpaceId()
    const asked = useRef(false)
    useEffect(() => {
      held = value
      shown = space
      if (asked.current) return
      asked.current = true
      set('opened')
    })
    return null
  }
  m = await mount(<Held />, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    delay: (_me, url) => (url === '/api/spaces' ? listed : 0),
  })
  expect([shown, held]).toEqual(['', 'opened'])
  await act(async () => release())
  await settle(() => shown !== '', 'the spaces')
  expect(held).toBe('opened')
})
