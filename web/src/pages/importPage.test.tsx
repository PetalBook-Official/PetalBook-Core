// @vitest-environment jsdom
import { afterEach, beforeAll, expect, it } from 'vitest'
import { SidebarProvider } from '@/components/ui/sidebar'
import { connectionZhCN } from '@/i18n/connection/zh-CN'
import { t } from '@/i18n'
import { badWire } from '@/testing/badWire'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import ImportPage from './ImportPage'

beforeAll(installDomShims)
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

async function importWith(lost: number) {
  m = await mount(null, {
    routes: [
      {
        path: '/s/:space/import',
        element: (
          <SidebarProvider>
            <ImportPage />
          </SidebarProvider>
        ),
      },
    ],
    entries: ['/s/default/import'],
    fixtures: { mode: 'single' },
  })
  const picker = () => document.querySelector<HTMLInputElement>('input[type="file"]')
  await settle(() => picker() !== null, 'the page')
  const net = badWire(globalThis.fetch)
  globalThis.fetch = net.wire
  net.fault(/\/import/, { kind: 'reset', deliver: true }, { method: 'POST', times: lost })
  Object.defineProperty(picker()!, 'files', { value: [new File(['# One'], 'one.md')] })
  picker()!.dispatchEvent(new Event('change', { bubbles: true }))
  const send = () => document.querySelector<HTMLButtonElement>('form button[type="submit"]')
  await settle(() => send()?.disabled === false && document.body.textContent!.includes('one.md'), 'the file')
  send()!.click()
  return net
}

const check = connectionZhCN.write.unknownCheck

it('an import whose answer never came is asked for again with its id, and is done', async () => {
  const net = await importWith(1)
  await settle(() => net.writes().length === 2 && document.body.textContent!.includes(t.import.doneTitle), 'the report')
  const [first, second] = net.writes()
  expect(first!.id).toBeTruthy()
  expect(second!.id).toBe(first!.id)
  expect(document.body.textContent).not.toContain(check)
})

it('an import that is never answered is not said to have failed, and asks to look first', async () => {
  const net = await importWith(Infinity)
  await settle(() => document.body.textContent!.includes(check), 'what became of it')
  expect(document.body.textContent).not.toContain(t.import.failed)
  expect(new Set(net.writes().map((w) => w.id)).size).toBe(1)
  expect(net.writes()).toHaveLength(2)
})
