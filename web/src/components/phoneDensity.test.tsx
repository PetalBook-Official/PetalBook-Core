// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { seedTodos } from '@/api/fixtures/data/todos'
import { SettingsRow } from '@/components/settings/SettingsParts'
import TodosPage from '@/components/todos/TodosPage'
import { Switch } from '@/components/ui/switch'
import { SidebarProvider } from '@/components/ui/sidebar'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'

// What the phone's density does to the shared shapes (jsdom has no layout, so the classes that do it are read).

let m: FxMounted | undefined
beforeAll(installDomShims)
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const classes = (el: Element | null | undefined) => (el?.getAttribute('class') ?? '').split(/\s+/)

describe('a settings row with a small control', () => {
  it('stays on one line on a touch screen and still stacks for a mouse', async () => {
    m = await mount(
      <>
        <SettingsRow inline title="Switch" help="One line of help">
          <Switch />
        </SettingsRow>
        <SettingsRow title="Field">
          <input />
        </SettingsRow>
      </>,
      { fixtures: true },
    )
    const [inline, stacked] = [...document.querySelectorAll('[data-slot="settings-row"]')]
    expect(classes(inline)).not.toContain('@max-xl:flex-col')
    expect(classes(inline)).toContain('pointer-fine:@max-xl:flex-col')
    expect(classes(inline!.lastElementChild)).toContain('pointer-fine:@max-xl:w-full')
    expect(classes(inline!.lastElementChild)).not.toContain('@max-xl:w-full')
    expect(classes(stacked)).toContain('@max-xl:flex-col')
  })
})

describe('the to-dos on a touch screen', () => {
  it('draws each group as rows with no box and no rule, the box of a row on the first line of its title', async () => {
    m = await mount(
      <SidebarProvider>
        <Routes>
          <Route path="/todos" element={<TodosPage />} />
        </Routes>
      </SidebarProvider>,
      {
        entries: ['/todos'],
        signIn: true,
        fixtures: {
          mode: 'accounts',
          empty: true,
          signedIn: false,
          data: (d) => seedTodos(d.todos, d.auth.users[0]!.id, d.spaces[0]!.info, Date.now(), 'UTC'),
        },
      },
    )
    await settle(() => !!document.querySelector('[data-todo]'), 'the to-dos')
    const lists = [...document.querySelectorAll('[data-group] ul')]
    expect(lists.length).toBeGreaterThan(0)
    for (const list of lists) {
      expect(list.className).not.toMatch(/border|divide/)
      for (const item of list.children) {
        expect(item.className).not.toMatch(/\bborder/)
        expect(classes(item)).toContain('items-start')
        // 36 px (44 to a finger, by the label's own rule) beside a title of 8 + 20 + 8 (12 + 20 + 12).
        expect(classes(item.querySelector('label'))).toContain('size-9')
        const title =
          item.querySelector('a, [data-slot="todo-about"]')?.closest('a') ?? item.querySelector('span.block')
        expect(classes(title)).toEqual(expect.arrayContaining(['py-2', 'pointer-coarse:py-3']))
      }
    }
  })
})
