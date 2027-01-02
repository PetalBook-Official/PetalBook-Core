// @vitest-environment jsdom
import { act, useState } from 'react'
import { Route, Routes } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { useSpaces } from '@/api/hooks'
import type { GuestTextsOfPage, PageGuests, SpaceInfo } from '@/api/types'
import { TenantProvider } from '@/components/layout/TenantProvider'
import { useOffered } from '@/components/settings/useAvailability'
import { tgu } from '@/i18n/guests'
import { tsh } from '@/i18n/sharing'
import { absoluteTime, dayToCome } from '@/lib/time'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { GuestTextsDialog } from './GuestTexts'
import { GuestTextsNotice } from './GuestTextsNotice'
import { GuestTextsSection } from './GuestTextsSection'

const words = tgu.texts
const PAGE = '01FPLAN001'

beforeAll(async () => {
  installDomShims()
  // (Read once, which takes a busy machine longer than a test waits.)
  await import('@/components/device/ChangeText')
})
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
let restore: (() => void) | undefined
afterEach(async () => {
  await m?.unmount()
  restore?.()
  m = restore = undefined
})

// What the server holds, as the test sets it.
interface Server {
  guests: boolean
  // What the person may do in the space.
  permissions?: SpaceInfo['permissions']
  items: GuestTextsOfPage[]
  page: PageGuests
  deleteStatus: number
  asked: { method: string; url: string }[]
}

const held = (over: Partial<PageGuests> = {}): PageGuests => ({
  mark: null,
  paused: '',
  waiting: 0,
  held: [
    {
      id: 'h1',
      version: 'v7',
      at: '2026-05-04T10:20:00Z',
      until: '2026-06-03T10:20:00Z',
      why: 'conflict',
      baseRev: 'r1',
      body: 'words of a guest\n',
      base: 'words\n',
    },
  ],
  ...over,
})

let space = ''
async function start(ui: React.ReactNode, over: Partial<Server> = {}) {
  const server: Server = {
    guests: true,
    items: [{ page: PAGE, count: 1, bytes: 17, oldest: '2026-05-04T10:20:00Z' }],
    page: held(),
    deleteStatus: 204,
    asked: [],
    ...over,
  }
  const json = (status: number, body?: unknown) =>
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', 'petalbook-api': '1' },
    })
  m = await mount(
    <TenantProvider>
      <Routes>
        <Route path="/s/:space" element={ui} />
      </Routes>
    </TenantProvider>,
    {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
        const s = fx.data.spaces[0]
        space = s.info.id
        s.pages.push({ id: PAGE, folder: '', file: 'Plan.md', meta: { title: 'Plan' }, body: '', updated: 0 })
        const inner = globalThis.fetch
        restore = () => void (globalThis.fetch = inner)
        globalThis.fetch = async (input, init) => {
          const url = String(input instanceof Request ? input.url : input)
          const method = init?.method ?? 'GET'
          if (url.includes('/guests')) {
            server.asked.push({ method, url })
            if (method === 'DELETE') {
              if (server.deleteStatus !== 204)
                return json(server.deleteStatus, { error: { code: 'not_found', message: '' } })
              server.page = held({ held: [] })
              server.items = []
              return json(204)
            }
            if (method === 'POST') return json(204)
            return json(200, url.includes('/pages/') ? server.page : { items: server.items })
          }
          const answer = await inner(input, init)
          if (server.permissions && url.endsWith('/api/spaces')) {
            const { spaces, ...rest } = (await answer.json()) as { spaces: SpaceInfo[] }
            return json(200, { ...rest, spaces: spaces.map((x) => ({ ...x, permissions: server.permissions })) })
          }
          if (!url.endsWith('/api/meta')) return answer
          return json(200, { ...(await answer.json()), ...(server.guests && { guests: true }) })
        }
        return [`/s/${space}`]
      },
    },
  )
  return server
}

function WithSpace({ show }: { show: 'dialog' | 'notice' }) {
  const [open, setOpen] = useState(true)
  const s = useSpaces().data?.spaces.find((x) => x.id === space)
  if (!s) return null
  return show === 'dialog' ? (
    <GuestTextsDialog space={s} page={PAGE} open={open} onOpenChange={setOpen} />
  ) : (
    <GuestTextsNotice space={s} page={PAGE} open />
  )
}

const text = () => document.body.textContent ?? ''
const says = (what: string) => settle(() => text().includes(what), what)
const button = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === label && !b.closest('[hidden]'),
  )
const date = () => absoluteTime(held().held[0].at)
const look = () => button(words.lookAt(date()))!
const trash = () => button(words.removeAt(date()))!

describe('the texts of guests of a page', () => {
  it('are listed with their date, why and the day they are deleted', async () => {
    await start(<WithSpace show="dialog" />)
    await says(words.why.conflict)
    expect(text()).toContain(words.at(date()))
    expect(text()).toContain(words.until(dayToCome(held().held[0].until)))
    // The whole row opens the text; the bin is the only button beside it.
    expect(look().textContent).toContain(words.why.conflict)
    expect(look().closest('li')!.querySelectorAll('button')).toHaveLength(2)
  })

  it('shows the text, and goes back to the list', async () => {
    await start(<WithSpace show="dialog" />)
    await says(words.why.conflict)
    await click(look())
    await says('words of a guest')
    expect(button(words.copy)).toBeTruthy()
    await click(button(words.back)!)
    await settle(() => look() !== undefined, 'the list')
    await settle(() => document.activeElement === look(), 'the focus')
  })

  it('asks before deleting, and sends id and version', async () => {
    const server = await start(<WithSpace show="dialog" />)
    await says(words.why.conflict)
    await click(trash())
    await says(words.removeTitle)
    expect(server.asked.some((x) => x.method === 'DELETE')).toBe(false)
    await click(button(tsh.back)!)
    await settle(() => document.activeElement === trash(), 'the focus')
    await click(trash())
    await click(button(words.remove)!)
    await says(words.none)
    expect(server.asked.find((x) => x.method === 'DELETE')!.url).toContain(`/pages/${PAGE}/guests/held/h1?version=v7`)
  })

  it('reads the list again when the guest has replaced the text', async () => {
    const server = await start(<WithSpace show="dialog" />, { deleteStatus: 404 })
    await says(words.why.conflict)
    const reads = () => server.asked.filter((x) => x.method === 'GET' && x.url.includes('/pages/')).length
    const before = reads()
    await click(trash())
    await click(button(words.remove)!)
    await settle(() => reads() > before && look() !== undefined, 'the list again', 750)
  })

  it('offers to resume where guests have written as much as they may', async () => {
    const server = await start(<WithSpace show="dialog" />, { page: held({ paused: 'size', held: [] }) })
    await says(words.paused.size)
    await click(button(words.more)!)
    await settle(() => server.asked.some((x) => x.method === 'POST' && x.url.endsWith('/guests/more')), 'sent')
  })
})

describe('the notice of a page with texts of guests', () => {
  const notice = () => document.querySelector('[data-slot="guest-texts-notice"]')

  it('is put away until there is something else to say', async () => {
    const first = await start(<WithSpace show="notice" />)
    await says(words.notice(1))
    await click(button(words.dismiss)!)
    await settle(() => notice() === null, 'gone', 750)
    const again = async (items: GuestTextsOfPage[]) => {
      await m!.unmount()
      restore!()
      return start(<WithSpace show="notice" />, { items })
    }
    const same = await again(first.items)
    await settle(() => same.asked.length > 0, 'asked')
    expect(notice()).toBeNull()
    await again([{ ...first.items[0], count: 2 }])
    await says(words.notice(2))
  })

  it('opens the list', async () => {
    await start(<WithSpace show="notice" />)
    await says(words.notice(1))
    await click(button(words.view)!)
    await says(words.why.conflict)
  })

  it('asks for nothing when the server says there can be none', async () => {
    const server = await start(<WithSpace show="notice" />, { guests: false })
    await settle(() => m!.qc.getQueryData(['meta']) !== undefined, 'meta')
    expect(server.asked).toEqual([])
    expect(notice()).toBeNull()
  })
})

describe('the texts of guests in the settings of a space', () => {
  it('lists a deleted page, and opens it', async () => {
    await start(<GuestTextsSection />, {
      items: [{ page: '01FGONE0001', count: 2, bytes: 9, oldest: '2026-05-04T10:20:00Z', paused: 'held' }],
    })
    await says(words.deletedPage)
    expect(text()).toContain(words.count(2))
    expect(text()).toContain(words.pausedShort)
    await click([...document.querySelectorAll('button')].find((b) => b.textContent!.includes(words.deletedPage))!)
    await says(words.why.conflict)
  })

  it('are asked for only by somebody who may write', async () => {
    const Listed = () => {
      const s = useSpaces().data?.spaces.find((x) => x.id === space)
      useOffered(['publishing'], space)
      return <>{s && `permissions: ${s.permissions.join()}`}</>
    }
    const asks = async (permissions?: SpaceInfo['permissions']) => {
      const server = await start(<Listed />, { permissions })
      await settle(() => text().includes('permissions: '), 'the space')
      await act(async () => void (await new Promise((r) => setTimeout(r, 100))))
      return server.asked.length
    }
    expect(await asks()).toBe(1)
    await m!.unmount()
    restore!()
    expect(await asks(['read'])).toBe(0)
  })
})
