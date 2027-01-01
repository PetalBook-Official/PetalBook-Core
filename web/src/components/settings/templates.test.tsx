// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import type { FixtureServer } from '@/api/fixtures/server'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { tt } from '@/i18n/templates'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { shareSpace } from '@/api/fixtures/data/scenes'
import SettingsRoute from './SettingsRoute'

// What the page keeps in the browser: all but the name of who is signed in (api/client).
const kept = () => Object.keys(localStorage).filter((k) => k !== 'pb.signedIn' && k !== 'pb.last-in')

// The templates section of a space's settings, against the fixture server.

// Counts the times the section's code is loaded (the factory runs on the first import).
const chunk = vi.hoisted(() => ({ loaded: 0 }))
vi.mock('./TemplatesPanel', async (importOriginal) => {
  chunk.loaded++
  return importOriginal()
})

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  hold = () => 0
})

// Which requests are held back, and until when; a test sets it while the section is open.
let hold: (method: string, url: string) => number | Promise<unknown> = () => 0

let m: FxMounted | undefined
let still: (() => void) | undefined
afterEach(async () => {
  still?.()
  still = undefined
  await m?.unmount()
  m = undefined
})

// Motions run and none of them ends: a form that is being closed is still there.
function endlessMotion() {
  const running = () => ({
    onfinish: null,
    finished: new Promise(() => {}),
    cancel: () => {},
    finish: () => {},
    effect: { getComputedTiming: () => ({ progress: 0.5 }) },
  })
  exitGhostSwitch.off = false
  Object.assign(Element.prototype, { animate: running })
  return () => {
    exitGhostSwitch.off = true
    delete (Element.prototype as { animate?: unknown }).animate
  }
}

const routes = (
  <Routes>
    <Route path="/settings/:section?" element={<SettingsRoute />} />
  </Routes>
)
const dialog = () => document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')!
const panelText = () => dialog().textContent ?? ''
const button = (label: string) =>
  [...dialog().querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
  ) as HTMLButtonElement | undefined
const row = (name: string) => dialog().querySelector<HTMLElement>(`li[data-template="${name}"]`)
const field = (id: string) =>
  dialog().querySelector<HTMLInputElement & HTMLTextAreaElement & HTMLSelectElement>(`#${id}`)!
const puts = () =>
  m!.requests.filter((r) => r.method === 'PUT' && /\/templates\/[^/]+$/.test(r.url) && !r.url.endsWith('/defaults'))
const lastPut = () =>
  JSON.parse(puts().at(-1)!.body!) as { baseRev: string; meta: Record<string, unknown>; body: string }
const defaultsPuts = () =>
  m!.requests.filter((r) => r.method === 'PUT' && r.url.endsWith('/templates/defaults')).map((r) => JSON.parse(r.body!))
const send = (server: FixtureServer, method: string, path: string, body: unknown) => server.on()(method, path, body)
const listed = () =>
  m!.fx.call('GET', '/api/spaces/default/templates').body as {
    templates: { name: string; rev: string; meta: Record<string, unknown> }[]
    defaults: { folders: Record<string, string>; quickNote: string }
  }

const DIARY = {
  baseRev: '',
  meta: { title: '{{date}} 日记', tags: ['日记'], status: 'draft' },
  body: '## 今天\n{{time}}\n',
}
const seed = (s: FixtureServer) => {
  send(s, 'PUT', '/templates/日记', DIARY)
  send(s, 'PUT', '/templates/会议', { baseRev: '', meta: { title: '会议' }, body: '议程\n' })
  send(s, 'POST', '/folders', { path: 'Work' })
}

async function openSingle(scene: (server: FixtureServer) => void = seed) {
  m = await mount(routes, {
    entries: (server) => (scene(server), ['/settings/templates']),
    fixtures: { mode: 'single' },
    delay: (method, url) => hold(method, url),
  })
  await settle(() => dialog() !== null && panelText().includes(tt.settings.title), 'the section')
}

async function openAs(role: 'editor' | 'viewer') {
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: (server) => {
      const { space, owner } = shareSpace(server, role)
      owner.request('PUT', `/api/spaces/${space}/templates/日记`, DIARY)
      owner.request('POST', `/api/spaces/${space}/folders`, { path: 'Work' })
      owner.request('PUT', `/api/spaces/${space}/templates/defaults`, { folder: 'Work', template: '日记' })
      localStorage.setItem('pb.space', space)
      return ['/settings/templates']
    },
  })
  await settle(() => dialog() !== null && panelText().includes(tt.settings.title), 'the section')
}

const alertDialog = () => document.querySelector('[role="alertdialog"]')

describe('the templates section: someone who manages the space', () => {
  it('is its own chunk: another section does not load it, this one does', async () => {
    m = await mount(routes, { entries: ['/settings/general'], fixtures: { mode: 'single' } })
    await settle(() => dialog() !== null && panelText().length > 0, 'the dialog')
    expect(chunk.loaded).toBe(0)
    await m.unmount()
    m = undefined
    await openSingle()
    expect(chunk.loaded).toBe(1)
  })

  it('lists the templates, says where each is the default, and names the variables in the help', async () => {
    await openSingle((s) => {
      seed(s)
      send(s, 'PUT', '/templates/defaults', { folder: 'Work', template: '日记' })
      send(s, 'PUT', '/templates/defaults', { quickNote: '会议' })
    })
    expect(row('日记')!.textContent).toContain(tt.settings.folderBadge(1))
    expect(row('会议')!.textContent).toContain(tt.settings.quickBadge)
    expect(dialog().querySelector('li[data-default="Work"]')!.textContent).toContain('日记')
    expect(field('template-quick').value).toBe('会议')
    // The variables are in the "?" of the heading.
    await click(dialog().querySelector<HTMLElement>('[data-slot="help-popover"]'))
    await settle(() => document.querySelector('[data-slot="popover-content"]') !== null, 'the help')
    for (const v of ['{{date}}', '{{time}}', '{{datetime}}'])
      expect(document.querySelector('[data-slot="popover-content"]')!.textContent).toContain(v)
  })

  it('says so when there are no templates', async () => {
    await openSingle(() => {})
    expect(panelText()).toContain(tt.settings.none)
    // With none there is no folder default to set, and nothing is said of one.
    expect(panelText()).not.toContain(tt.defaults.noFolders)
    expect(button(tt.defaults.addFolder)).toBeUndefined()
  })

  it('makes a template: the name is checked first, and what is sent is the header and the body', async () => {
    await openSingle()
    await click(button(tt.settings.newTemplate))
    const create = () => button(tt.settings.create)!
    expect(create().disabled).toBe(true)
    await type(field('template-name'), '日记')
    expect(panelText()).toContain(tt.settings.nameExists)
    expect(create().disabled).toBe(true)
    await type(field('template-name'), 'a/b')
    expect(panelText()).toContain(tt.settings.nameChars)
    await type(field('template-name'), '周报')
    expect(create().disabled).toBe(false)
    await type(field('template-title'), ' 周报 {{date}} ')
    await type(field('template-tags'), '周报, 工作，周报')
    await type(field('template-body'), '## 本周\n')
    await click(create())
    await settle(() => puts().length === 1, 'the request')
    expect(puts()[0].url).toContain('/templates/%E5%91%A8%E6%8A%A5')
    expect(lastPut()).toEqual({
      baseRev: '',
      meta: { title: '周报 {{date}}', tags: ['周报', '工作'] },
      body: '## 本周\n',
    })
    await settle(() => row('周报') !== null, 'the template in the list')
  })

  it('lays the header fields of a row on one line: a field with a hint under it does not stretch its row', async () => {
    await openSingle()
    await click(button(tt.settings.newTemplate))
    for (const id of ['template-title', 'template-subtitle', 'template-type', 'template-tags']) {
      const box = field(id).closest('div.grid')!
      expect(box.className, id).toContain('content-start')
      expect(box.firstElementChild!.tagName, id).toBe('LABEL')
    }
    // Title and subtitle, type and tags are the two rows of one grid.
    expect(field('template-title').parentElement!.parentElement).toBe(
      field('template-tags').parentElement!.parentElement,
    )
  })

  it('offers the types of the space, and sends the one picked', async () => {
    await openSingle((s) => {
      seed(s)
      send(s, 'PUT', '/types/task', { title: '任务', fields: [{ key: 'status', kind: 'text' }] })
    })
    await click(button(tt.settings.newTemplate))
    await type(field('template-name'), 'todo')
    expect([...field('template-type').options].map((o) => o.value)).toEqual(['', 'task'])
    await type(field('template-type'), 'task')
    await click(button(tt.settings.create))
    await settle(() => puts().length === 1, 'the request')
    expect(lastPut().meta).toEqual({ type: 'task' })
  })

  it('opens a template with its body, changes it from its rev and keeps the header fields the form does not have', async () => {
    await openSingle()
    await click(row('日记')!.querySelector('button'))
    await settle(() => field('template-body') !== null && field('template-body').value !== '', 'the body')
    expect(field('template-body').value).toBe('## 今天\n{{time}}\n')
    expect(field('template-title').value).toBe('{{date}} 日记')
    expect(field('template-tags').value).toBe('日记')
    expect(field('template-name').readOnly).toBe(true)
    expect(panelText()).toContain(tt.settings.otherFields(1))
    expect(button(tt.settings.save)!.disabled).toBe(true)
    const rev = listed().templates.find((x) => x.name === '日记')!.rev
    await type(field('template-body'), '## 今天\n{{datetime}}\n')
    await click(button(tt.settings.save))
    await settle(() => puts().length === 1, 'the request')
    expect(lastPut()).toEqual({
      baseRev: rev,
      meta: { status: 'draft', title: '{{date}} 日记', tags: ['日记'] },
      body: '## 今天\n{{datetime}}\n',
    })
    await settle(() => button(tt.settings.save)?.disabled === true, 'saved')
    expect(listed().templates.find((x) => x.name === '日记')!.rev).not.toBe(rev)
  })

  it('does not save over a change someone else made meanwhile: what was typed stays, beside the other version', async () => {
    await openSingle()
    await click(row('日记')!.querySelector('button'))
    await settle(() => field('template-body') !== null && field('template-body').value !== '', 'the body')
    await type(field('template-title'), '我的标题')
    await type(field('template-body'), '我的正文')
    const rev = listed().templates.find((x) => x.name === '日记')!.rev
    expect(
      send(m!.fx, 'PUT', '/templates/日记', { baseRev: rev, meta: { title: '别人的标题' }, body: '别人的正文' }).status,
    ).toBe(200)
    // The server refuses a save made from the old rev, and sends the template as it is now.
    m!.fx.fail(
      'PUT',
      '/api/spaces/default/templates/:name',
      409,
      { code: 'conflict', current: listed().templates.find((x) => x.name === '日记') },
      { times: 1 },
    )
    await click(button(tt.settings.save))
    await settle(() => panelText().includes(tt.settings.conflict.title), 'the conflict')
    await settle(() => panelText().includes('别人的正文'), 'their version')
    expect(field('template-title').value).toBe('我的标题')
    expect(field('template-body').value).toBe('我的正文')
    // The other version is shown, with its changes.
    expect(panelText()).toContain('别人的标题')
    expect(panelText()).toContain('别人的正文')
    expect(listed().templates.find((x) => x.name === '日记')!.meta.title).toBe('别人的标题')
  })

  // The other person's save has happened; the next save from the old rev is refused with the template as it is now.
  async function openInConflict() {
    await openSingle()
    await click(row('日记')!.querySelector('button'))
    await settle(() => field('template-body') !== null && field('template-body').value !== '', 'the body')
    await type(field('template-title'), '我的标题')
    await type(field('template-body'), '我的正文')
    const rev = listed().templates.find((x) => x.name === '日记')!.rev
    send(m!.fx, 'PUT', '/templates/日记', {
      baseRev: rev,
      meta: { title: '别人的标题', status: 'draft' },
      body: '别人的正文',
    })
    m!.fx.fail(
      'PUT',
      '/api/spaces/default/templates/:name',
      409,
      { code: 'conflict', current: listed().templates.find((x) => x.name === '日记') },
      { times: 1 },
    )
    await click(button(tt.settings.save))
    await settle(() => panelText().includes('别人的正文'), 'their version')
    return rev
  }

  it('a conflict: taking their version replaces the form with it and forgets the text kept in the browser', async () => {
    await openInConflict()
    expect(kept()).toHaveLength(1)
    expect(dialog().querySelector('[data-conflict]')!.textContent).toContain(tt.settings.conflict.changed)
    await click(button(tt.settings.conflict.useTheirs))
    expect(field('template-title').value).toBe('别人的标题')
    expect(field('template-body').value).toBe('别人的正文')
    expect(dialog().querySelector('[data-conflict]')).toBeNull()
    expect(kept()).toHaveLength(0)
    expect(puts()).toHaveLength(1)
  })

  it('a conflict: saving over theirs sends what was typed from their rev', async () => {
    await openInConflict()
    expect(button(tt.settings.save)!.disabled).toBe(true)
    const theirRev = listed().templates.find((x) => x.name === '日记')!.rev
    await click(button(tt.settings.conflict.overwrite))
    await settle(() => puts().length === 2, 'the second request')
    expect(lastPut()).toEqual({
      baseRev: theirRev,
      meta: { status: 'draft', title: '我的标题', tags: ['日记'] },
      body: '我的正文',
    })
    await settle(() => dialog().querySelector('[data-conflict]') === null, 'resolved')
    expect(listed().templates.find((x) => x.name === '日记')!.meta.title).toBe('我的标题')
    expect(field('template-body').value).toBe('我的正文')
    expect(kept()).toHaveLength(0)
  })

  // After saving over theirs the list and the template are read again; whichever comes back first, the form ends on
  // what was saved, with the conflict closed.
  for (const first of ['the list', 'the template'] as const) {
    it(`a conflict: saving over theirs ends on what was saved when ${first} is read back first`, async () => {
      await openInConflict()
      let release!: () => void
      const later = new Promise<void>((r) => (release = r))
      const one = (url: string) => /\/templates\/[^/?]+$/.test(url)
      hold = (method, url) =>
        method === 'GET' && /\/templates(\/|$|\?)/.test(url) && one(url) === (first === 'the list') ? later : 0
      const reads = () => m!.requests.filter((r) => r.method === 'GET' && /\/templates(\/|$|\?)/.test(r.url))
      const before = reads().length
      await click(button(tt.settings.conflict.overwrite))
      await settle(() => puts().length === 2, 'the second request')
      // Both reads after the save are on their way, the held one too, before it is let go.
      await settle(
        () =>
          reads()
            .slice(before)
            .filter((r) => one(r.url) === (first === 'the list')).length > 0,
        'the reads',
      )
      release()
      await settle(() => dialog().querySelector('[data-conflict]') === null, 'resolved')
      expect(field('template-title').value).toBe('我的标题')
      expect(field('template-body').value).toBe('我的正文')
      expect(kept()).toHaveLength(0)
    })
  }

  it('a conflict: the text kept in the browser is offered beside their version however old it is', async () => {
    await openInConflict()
    const key = kept()[0]
    const old = JSON.stringify({
      ...JSON.parse(localStorage.getItem(key)!),
      savedAt: Date.now() - 400 * 24 * 3600 * 1000,
    })
    await click(button(tt.close) ?? button(tt.cancel))
    localStorage.setItem(key, old)
    await click(row('日记')!.querySelector('button'))
    await settle(() => field('template-body')?.value === '我的正文', 'my text')
    expect(dialog().querySelector('[data-conflict]')!.textContent).toContain('别人的正文')
  })

  it('a conflict: my version can be copied', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await openInConflict()
    await click(button(tt.settings.conflict.copyMine))
    expect(writeText).toHaveBeenCalledTimes(1)
    const text = (writeText.mock.calls[0] as unknown as [string])[0]
    expect(text).toContain('我的标题')
    expect(text).toContain('我的正文')
  })

  it('a conflict: that the browser cannot keep the text is said, until it can', async () => {
    const setItem = Storage.prototype.setItem
    let full = true
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) {
      if (full && k.startsWith('pb.template-draft.')) throw new DOMException('full', 'QuotaExceededError')
      setItem.call(this, k, v)
    })
    try {
      await openInConflict()
      await settle(() => panelText().includes(tt.settings.conflict.notKept), 'the words')
      full = false
      await type(field('template-body'), '我的正文，又写')
      await settle(() => !panelText().includes(tt.settings.conflict.notKept), 'the words gone')
    } finally {
      spy.mockRestore()
    }
  })

  it('a conflict: the text is still there after the page is loaded again', async () => {
    await openInConflict()
    await m!.unmount()
    m = undefined
    // The same browser storage; the server has their version.
    await openSingle((s) =>
      send(s, 'PUT', '/templates/日记', { baseRev: '', meta: { title: '别人的标题' }, body: '别人的正文' }),
    )
    await click(row('日记')!.querySelector('button'))
    await settle(() => field('template-body') !== null, 'the form')
    expect(field('template-title').value).toBe('我的标题')
    expect(field('template-body').value).toBe('我的正文')
    await settle(() => panelText().includes('别人的正文'), 'their version')
    expect(panelText()).toContain(tt.settings.conflict.title)
  })

  it('keeps what was saved in the form when reading the template again fails', async () => {
    await openSingle()
    await click(row('日记')!.querySelector('button'))
    await settle(() => field('template-body') !== null && field('template-body').value !== '', 'the body')
    await type(field('template-body'), '新的正文')
    m!.fx.fail('GET', '/api/spaces/default/templates/:name', 500, { code: 'internal' }, { times: 20 })
    await click(button(tt.settings.save))
    await settle(() => puts().length === 1, 'the request')
    await settle(() => button(tt.settings.save)!.disabled, 'saved')
    await settle(
      () => m!.requests.filter((r) => r.method === 'GET' && /\/templates\/[^/?]+$/.test(r.url)).length > 1,
      'the read again',
    )
    await new Promise((r) => setTimeout(r, 50))
    expect(field('template-body').value).toBe('新的正文')
    expect(dialog().querySelector('[data-conflict]')).toBeNull()
  })

  it('keeps a header title that is not text, as it is, when other fields are changed', async () => {
    await openSingle((s) => {
      send(s, 'PUT', '/templates/数字', {
        baseRev: '',
        meta: { title: 42, subtitle: ['a', 'b'], tags: ['x', 7] },
        body: 'b',
      })
    })
    await click(row('数字')!.querySelector('button'))
    await settle(() => field('template-body') !== null && field('template-body').value !== '', 'the body')
    expect(button(tt.settings.save)!.disabled).toBe(true)
    await type(field('template-body'), 'c')
    await click(button(tt.settings.save))
    await settle(() => puts().length === 1, 'the request')
    expect(lastPut().meta).toEqual({ title: 42, subtitle: ['a', 'b'], tags: ['x', 7] })
  })

  it('deletes a template only after a question that says what goes with it', async () => {
    await openSingle((s) => {
      seed(s)
      send(s, 'PUT', '/templates/defaults', { folder: 'Work', template: '日记' })
      send(s, 'PUT', '/templates/defaults', { quickNote: '日记' })
    })
    await click(row('日记')!.querySelector('button'))
    await settle(() => button(tt.settings.delete) !== undefined, 'the editor')
    await click(button(tt.settings.delete))
    await settle(() => alertDialog() !== null, 'the question')
    expect(alertDialog()!.textContent).toContain(tt.settings.deleteHelp(1, true))
    expect(m!.requests.some((r) => r.method === 'DELETE')).toBe(false)
    await click([...alertDialog()!.querySelectorAll('button')].find((b) => b.textContent === tt.cancel))
    await settle(() => alertDialog() === null, 'the question closed')
    expect(m!.requests.some((r) => r.method === 'DELETE')).toBe(false)
    await click(button(tt.settings.delete))
    await settle(() => alertDialog() !== null, 'the question')
    await click([...alertDialog()!.querySelectorAll('button')].find((b) => b.textContent === tt.settings.deleteConfirm))
    await settle(() => row('日记') === null, 'the template gone')
    expect(
      m!.requests.some(
        (r) => r.method === 'DELETE' && /\/templates\/%E6%97%A5%E8%AE%B0\?baseRev=[0-9a-f]{40}$/.test(r.url),
      ),
    ).toBe(true)
    // The defaults that named it went with it.
    await settle(() => dialog().querySelector('li[data-default]') === null, 'the folder default gone')
    expect(field('template-quick').value).toBe('')
    expect(listed().defaults).toEqual({ folders: {}, quickNote: '' })
  })

  it('leaves what is being typed on another template when a deletion closed early is done', async () => {
    await openSingle()
    let letGo!: () => void
    const held = new Promise<void>((r) => (letGo = r))
    hold = (method) => (method === 'DELETE' ? held : 0)
    const ask = (label: string) => [...alertDialog()!.querySelectorAll('button')].find((b) => b.textContent === label)
    await click(row('日记')!.querySelector('button'))
    await settle(() => button(tt.settings.delete) !== undefined, 'the editor')
    await click(button(tt.settings.delete))
    await settle(() => alertDialog() !== null, 'the question')
    await click(ask(tt.settings.deleteConfirm))
    if (alertDialog()) await click(ask(tt.cancel))
    await settle(() => alertDialog() === null, 'the question closed')
    await click(row('会议')!.querySelector('button'))
    await settle(() => field('template-title')?.value === '会议', 'the other editor')
    await type(field('template-title'), 'my long typed text')
    await act(async () => letGo())
    await settle(() => row('日记') === null, 'the deletion')
    expect(field('template-title')?.value).toBe('my long typed text')
  })

  it.each([
    ['nothing', false],
    ['another new one', true],
  ])('opens and closes nothing when the form that made a template was left: %s is open', async (_, again) => {
    await openSingle()
    let letGo!: () => void
    const held = new Promise<void>((r) => (letGo = r))
    await click(button(tt.settings.newTemplate))
    await type(field('template-name'), '周报')
    hold = (method) => (method === 'PUT' ? held : 0)
    await click(button(tt.settings.create))
    await click(button(tt.cancel))
    if (again) {
      await click(button(tt.settings.newTemplate))
      await type(field('template-name'), '月报')
    }
    await act(async () => letGo())
    await settle(() => row('周报') !== null, 'the new template')
    expect(row('周报')!.querySelector('button')!.getAttribute('aria-expanded')).toBe('false')
    expect(field('template-name')?.value).toBe(again ? '月报' : undefined)
  })

  it('leaves what is being typed on another template when a new one is made meanwhile', async () => {
    await openSingle()
    let letGo!: () => void
    const held = new Promise<void>((r) => (letGo = r))
    await click(button(tt.settings.newTemplate))
    await type(field('template-name'), '周报')
    hold = (method) => (method === 'PUT' ? held : 0)
    await click(button(tt.settings.create))
    await click(row('会议')!.querySelector('button'))
    await settle(() => field('template-title')?.value === '会议', 'the other editor')
    await type(field('template-title'), 'my long typed text')
    await act(async () => letGo())
    await settle(() => row('周报') !== null, 'the new template')
    expect(field('template-title')?.value).toBe('my long typed text')
  })

  it('leaves what is being typed on another template when a new one is made while its form still closes', async () => {
    await openSingle()
    let letGo!: () => void
    const held = new Promise<void>((r) => (letGo = r))
    await click(button(tt.settings.newTemplate))
    await type(field('template-name'), '周报')
    hold = (method) => (method === 'PUT' ? held : 0)
    await click(button(tt.settings.create))
    still = endlessMotion()
    await click(row('会议')!.querySelector('button'))
    await settle(() => field('template-title')?.value === '会议', 'the other editor')
    await type(field('template-title'), 'my long typed text')
    await act(async () => letGo())
    await settle(() => row('周报') !== null, 'the new template')
    expect(field('template-title')?.value).toBe('my long typed text')
    expect(row('会议')!.querySelector('button')!.getAttribute('aria-expanded')).toBe('true')
  })

  it('does not delete what someone else changed meanwhile, and says so', async () => {
    await openSingle()
    await click(row('会议')!.querySelector('button'))
    await settle(() => button(tt.settings.delete) !== undefined, 'the editor')
    const rev = listed().templates.find((x) => x.name === '会议')!.rev
    send(m!.fx, 'PUT', '/templates/会议', { baseRev: rev, meta: { title: '新会议' }, body: '新' })
    m!.fx.fail(
      'DELETE',
      '/api/spaces/default/templates/:name',
      409,
      { code: 'conflict', current: listed().templates.find((x) => x.name === '会议') },
      { times: 1 },
    )
    await click(button(tt.settings.delete))
    await settle(() => alertDialog() !== null, 'the question')
    await click([...alertDialog()!.querySelectorAll('button')].find((b) => b.textContent === tt.settings.deleteConfirm))
    await settle(() => document.body.textContent!.includes(tt.settings.deleteChanged), 'the message')
    expect(listed().templates.map((x) => x.name)).toContain('会议')
  })

  it('sets the default template of a folder from the list, takes it away, and sets the one of quick notes', async () => {
    await openSingle()
    await click(button(tt.defaults.addFolder))
    await settle(() => button(tt.defaults.setFolder) !== undefined, 'the row')
    expect(button(tt.defaults.setFolder)!.disabled).toBe(true)
    await settle(
      () => dialog().querySelector(`select[aria-label="${tt.defaults.folder}"] option[value="Work"]`) !== null,
      'the folders',
    )
    await type(dialog().querySelector<HTMLSelectElement>(`select[aria-label="${tt.defaults.folder}"]`)!, 'Work')
    await type(dialog().querySelector<HTMLSelectElement>(`select[aria-label="${tt.defaults.template}"]`)!, '会议')
    await click(button(tt.defaults.setFolder))
    await settle(() => dialog().querySelector('li[data-default="Work"]') !== null, 'the default in the list')
    expect(defaultsPuts()).toEqual([{ folder: 'Work', template: '会议' }])
    await click(button(tt.defaults.removeOf('Work')))
    await settle(() => dialog().querySelector('li[data-default="Work"]') === null, 'the default gone')
    expect(defaultsPuts().at(-1)).toEqual({ folder: 'Work', template: '' })
    await type(field('template-quick'), '日记')
    await settle(() => listed().defaults.quickNote === '日记', 'the quick note default')
    expect(defaultsPuts().at(-1)).toEqual({ quickNote: '日记' })
    await type(field('template-quick'), '')
    await settle(() => listed().defaults.quickNote === '', 'the quick note default gone')
    // The row goes away once a default is set. Only folders can have one: the root is not offered.
    await click(button(tt.defaults.addFolder))
    await settle(() => dialog().querySelector(`select[aria-label="${tt.defaults.folder}"]`) !== null, 'the row again')
    const folders = [
      ...dialog().querySelectorAll<HTMLOptionElement>(`select[aria-label="${tt.defaults.folder}"] option`),
    ].map((o) => o.value)
    expect(folders.slice(1)).not.toContain('')
    expect(folders).toContain('Work')
  })
})

describe('the templates section: what the server refuses', () => {
  it('says that a space has at most 200 templates, in words', async () => {
    await openSingle()
    m!.fx.fail('PUT', '/api/spaces/default/templates/:name', 400, { code: 'template_limit' })
    await click(button(tt.settings.newTemplate))
    await type(field('template-name'), '多一个')
    await click(button(tt.settings.create))
    await settle(() => dialog().querySelector('form [role="alert"]') !== null, 'the message')
    expect(dialog().querySelector('form [role="alert"]')!.textContent).toBe(tt.errors.template_limit)
  })

  it('says that a template is too large, in words', async () => {
    await openSingle()
    m!.fx.fail('PUT', '/api/spaces/default/templates/:name', 400, { code: 'template_too_large' })
    await click(button(tt.settings.newTemplate))
    await type(field('template-name'), '大')
    await type(field('template-body'), 'x'.repeat(257 * 1024))
    await click(button(tt.settings.create))
    await settle(() => dialog().querySelector('form [role="alert"]') !== null, 'the message')
    expect(dialog().querySelector('form [role="alert"]')!.textContent).toBe(tt.errors.template_too_large)
  })

  it('says that a template is not there when it is set as a default after it was deleted', async () => {
    await openSingle()
    // Someone deletes it after this page was read.
    const rev = listed().templates.find((x) => x.name === '会议')!.rev
    expect(m!.fx.call('DELETE', `/api/spaces/default/templates/会议?baseRev=${rev}`).status).toBe(204)
    // The server no longer has it, so setting it as the default is refused.
    m!.fx.fail('PUT', '/api/spaces/default/templates/defaults', 400, { code: 'template_not_found' }, { times: 1 })
    await type(field('template-quick'), '会议')
    await settle(() => document.body.textContent!.includes(tt.errors.template_not_found), 'the message')
    // What the server has is read again: the box is back to what it was.
    await settle(() => field('template-quick').value === '', 'read again')
  })
})

describe('the templates section: someone who cannot manage the space', () => {
  it.each(['editor', 'viewer'] as const)(
    '%s reads the templates, and finds nothing to change them with',
    async (role) => {
      await openAs(role)
      expect(panelText()).toContain(tt.settings.helpReadOnly)
      expect(row('日记')).not.toBeNull()
      expect(button(tt.settings.newTemplate)).toBeUndefined()
      await click(row('日记')!.querySelector('button'))
      // The header and the body are text, not boxes; no save, delete or defaults to set.
      await settle(() => row('日记')!.textContent!.includes('## 今天'), 'the body')
      expect(row('日记')!.textContent).toContain('{{date}} 日记')
      expect(row('日记')!.querySelector('input, textarea, select')).toBeNull()
      expect(button(tt.settings.save)).toBeUndefined()
      expect(button(tt.settings.delete)).toBeUndefined()
      expect(button(tt.defaults.removeOf('Work'))).toBeUndefined()
      expect(button(tt.defaults.setFolder)).toBeUndefined()
      expect(button(tt.defaults.addFolder)).toBeUndefined()
      expect(field('template-quick').disabled).toBe(true)
      // The default is shown all the same.
      expect(dialog().querySelector('li[data-default="Work"]')).not.toBeNull()
      expect(m!.requests.filter((r) => r.method !== 'GET' && r.url !== '/api/login')).toEqual([])
    },
  )
})
