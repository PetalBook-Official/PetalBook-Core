// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import { addNotification } from '@/api/fixtures/data/area'
import NoticePage from '@/components/notifications/NoticePage'
import { tn } from '@/i18n/notify'
import { installDomShims, locationText, mount, settle, type FxMounted } from '@/testing/harness'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  toast.dismiss()
  await m?.unmount()
  m = undefined
})

const routes = (
  <Routes>
    <Route path="/notifications/:id" element={<NoticePage />} />
    <Route path="*" element={<p>elsewhere</p>} />
  </Routes>
)
const open = async (id: (add: (title: string) => string) => string, fail?: number) => {
  let made = ''
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      made = id((title) => {
        addNotification(fx.data, 'todo', 'SPACE1', { todo: 'T', title, space: '家', page: 'P1' })
        return fx.data.area.notifications.at(-1)!.id
      })
      if (fail !== undefined) fx.fail('GET', '/api/notifications/:id', fail, { code: 'internal' })
      return [`/notifications/${made}`]
    },
  })
  return made
}

describe('the address of a pushed notice', () => {
  it('marks it read and goes where it leads', async () => {
    const id = await open((add) => add('交房租'))
    await settle(() => locationText() === '/s/SPACE1/p/P1', 'there')
    await settle(() => m!.fx.data.area.notifications.find((n) => n.id === id)!.read, 'read')
  })

  it('opens the list with one sentence for a notice that is not there', async () => {
    await open(() => 'nothing')
    await settle(() => locationText() === '/notifications', 'the list')
    await settle(() => document.body.textContent!.includes(tn.push.gone), 'the sentence')
  })

  it('opens the list, and says nothing, without an answer', async () => {
    await open((add) => add('交房租'), 502)
    await settle(() => locationText() === '/notifications', 'the list')
    expect(document.body.textContent).not.toContain(tn.push.gone)
  })
})
