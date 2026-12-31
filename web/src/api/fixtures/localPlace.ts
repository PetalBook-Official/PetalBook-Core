// A phone's own place beside the account (docs/api.md, "A phone without an account"): what `/device/local/api` answers.
// Its spaces and to-dos are a fixture server's in local mode; the record of copies and the export are here.

import type { Handover } from '../types.ts'
import { emptySpace } from './data/model.ts'
import { deviceStorage } from './deviceStorage.ts'
import type { Reply } from './kit.ts'
import { createFixtureServer, type FixtureServer } from './server.ts'
import { makeZip } from './zip.ts'

export interface LocalPlace {
  fx: FixtureServer
  // By the id of the account.
  records: Record<string, Handover>
  unsaved: NonNullable<Handover['unsaved']>
  // `target` begins with `/api`, as the shell hands it on.
  handle(method: string, target: string, body?: string): Reply
}

const LONG = '市场部 2026 年度品牌活动策划、供应商往来与复盘资料汇总（含历史版本与附件）'

export function createLocalPlace(what: 'none' | 'some' | 'many' = 'some'): LocalPlace {
  const fx = createFixtureServer({
    local: true,
    data: (d) => {
      d.auth.local = { multiSpace: true, todos: true }
      d.spaces.length = 0
      if (what === 'none') return
      d.spaces.push(
        emptySpace({ id: '6J9W429GQW', name: '我的笔记' }),
        emptySpace({ id: '6J9W429GQX', name: 'Travel' }),
      )
      if (what === 'many')
        for (let i = 0; i < 98; i++)
          d.spaces.push(
            emptySpace({ id: `6J9W43${String(i).padStart(4, '0')}`, name: i === 3 ? LONG : `资料 ${i + 1}` }),
          )
    },
  })
  const place: LocalPlace = {
    fx,
    records: {},
    unsaved: [],
    handle(method, target, body) {
      const path = target.split('?')[0]!
      const of = /^\/api\/handover\/([\w-]+)$/.exec(path)?.[1]
      if (of !== undefined) {
        if (method === 'PUT') place.records[of] = JSON.parse(body ?? '') as Handover
        const record = place.records[of] ?? { asked: false, spaces: {} }
        const { unsaved } = place
        return { status: 200, body: { ...record, ...(method === 'GET' && unsaved.length ? { unsaved } : {}) } }
      }
      const zip = /^\/api\/spaces\/(\w+)\/export$/.exec(path)?.[1]
      if (zip !== undefined) {
        const s = fx.data.spaces.find((x) => x.info.id === zip)!
        const files = s.pages.map((p) => [p.folder ? `${p.folder}/${p.file}` : p.file, p.body] as const)
        return { status: 200, bytes: makeZip(Object.fromEntries(files)) }
      }
      if (method === 'GET' && path === '/api/storage') {
        const spaces = fx.data.spaces.map((x, i) => ({
          space: x.info.id,
          bytes: Math.round(30_000_000 / (i + 1)),
          attachments: Math.round(60_000_000 / (i + 1)),
          versions: Math.round(8_000_000 / (i + 1)),
        }))
        return { status: 200, body: deviceStorage(spaces, { attachments: undefined }) }
      }
      if (method !== 'GET') return { status: 404, body: { error: 'not_found', message: 'No such endpoint.' } }
      return fx.handle(method, target)
    },
  }
  const write = (space: string, folder: string, title: string) =>
    fx.call('POST', `/api/spaces/${space}/pages`, { folder, meta: { title }, body: `${title}\n` }).body as {
      id: string
    }
  for (const { info } of [...fx.data.spaces]) {
    const first = write(info.id, '', `${info.name} 1`)
    write(info.id, '2026', 'Plan')
    write(info.id, '2026', 'Packing list')
    if (info.id === '6J9W429GQW') {
      fx.call('PUT', `/api/spaces/${info.id}/pages/${first.id}/todo`, {})
      // As the device makes its ids.
      fx.data.todos.rows.at(-1)!.id = '0198f3a1b2c2a1b2c2'
    }
  }
  if (what !== 'none') {
    fx.call('POST', '/api/todos', { id: '0198f3a1b2c3a1b2c3', title: 'Renew the passport' })
    fx.call('POST', '/api/todos', { id: '0198f3a1b2c4a1b2c4', title: '给花浇水' })
  }
  return place
}
