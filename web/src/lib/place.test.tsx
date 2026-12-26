// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { api } from '@/api/client'
import { ConflictDialog } from '@/components/editor/ConflictDialog'
import { dictionaries } from '@/i18n'
import { apiErrorText } from '@/i18n/apiErrors'
import { tcn } from '@/i18n/connection'
import { connectionEn } from '@/i18n/connection/en-US'
import { connectionZhCN } from '@/i18n/connection/zh-CN'
import { inPlace, notePlace } from './place'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => {
  notePlace({ mode: 'accounts' })
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

const said = (v: unknown): string[] =>
  typeof v === 'string'
    ? [v]
    : typeof v === 'function'
      ? [(v as (x: string) => string)('t')]
      : Object.values(v as object).flatMap(said)

it('has words for this computer that name no server, engine or browser', () => {
  for (const d of Object.values(dictionaries))
    for (const s of said(d.local)) expect(s).not.toMatch(/server|engine|browser|服务器|引擎|浏览器/i)
})

it('says on this computer that the app does not answer, never that there is no connection', () => {
  const connected = tcn.label.away
  notePlace({ mode: 'single', local: { multiSpace: true } })
  expect(tcn.label.away).not.toBe(connected)
  expect(tcn.tryAgain).not.toBe('')
  for (const d of [connectionEn, connectionZhCN])
    for (const s of said(d.local)) expect(s).not.toMatch(/connect|server|network|engine|连接|服务器|网络|引擎/i)
  notePlace({ mode: 'accounts' })
  expect(tcn.label.away).toBe(connected)
})

it('takes the place from what the session says', async () => {
  const session = (body: object) =>
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json', 'PetalBook-API': '1' } }),
    )
  session({ mode: 'single', local: { multiSpace: true } })
  await api.session()
  expect(inPlace('server', 'here')).toBe('here')
  expect(apiErrorText('internal', {})).not.toContain('服务器')
  // A single-user server is a server.
  session({ mode: 'single' })
  await api.session()
  expect(inPlace('server', 'here')).toBe('server')
  expect(apiErrorText('internal', {})).toContain('服务器')
})

it('asks about another draft on this computer without speaking of a server', async () => {
  notePlace({ mode: 'single', local: { multiSpace: true } })
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const info = {
    kind: 'draft' as const,
    mine: { meta: [], body: 'a', title: '', subtitle: '', source: [], tags: [] },
    theirs: { meta: [], body: 'b', rev: 'r' },
  }
  await act(async () =>
    root.render(
      <ConflictDialog open info={info as never} onOpenChange={() => {}} onKeepMine={() => {}} onUseTheirs={() => {}} />,
    ),
  )
  const dialog = document.querySelector('[role="dialog"]')!
  expect(dialog.textContent).toContain(dictionaries['zh-CN'].local.draftTitle)
  expect(dialog.textContent).not.toContain('服务器')
  for (const b of dialog.querySelectorAll('button')) expect(b.title).not.toContain('服务器')
  await act(async () => root.unmount())
})
