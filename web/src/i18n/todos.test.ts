import { describe, expect, it } from 'vitest'
import { describeNotification } from '@/components/notifications/notifyText'
import { notifyEn } from './notify/en-US'
import { notifyZhCN } from './notify/zh-CN'
import { todosEn } from './todos/en-US'
import { todosZhCN } from './todos/zh-CN'
import { tn } from './notify'
import kinds from './notifyKinds.json'

// Every word of the to-dos is in both languages, and the notice of a fired reminder says what the design says.

type Tree = { [k: string]: string | ((...a: never[]) => string) | Tree }

// The leaves of a table with their paths; a function is called with plain arguments of its own arity.
function leaves(t: Tree, path = ''): [string, string][] {
  const out: [string, string][] = []
  for (const [k, v] of Object.entries(t)) {
    const at = path ? `${path}.${k}` : k
    if (typeof v === 'string') out.push([at, v])
    else if (typeof v === 'function')
      out.push([
        at,
        (v as (...a: unknown[]) => string)(
          ...Array.from({ length: v.length }, (_, i) => (i === 0 && at.endsWith('Due') ? 3 : `x${i}`)),
        ),
      ])
    else out.push(...leaves(v, at))
  }
  return out
}

describe('the words of the to-dos', () => {
  const en = leaves(todosEn as unknown as Tree)
  const zh = leaves(todosZhCN as unknown as Tree)

  it('have the same keys in both languages', () => {
    expect(en.map(([k]) => k)).toEqual(zh.map(([k]) => k))
  })
  it('are never empty, and the Chinese is not the English', () => {
    for (const [k, v] of en) expect(v.trim(), `en ${k}`).not.toBe('')
    for (const [k, v] of zh) expect(v.trim(), `zh ${k}`).not.toBe('')
    for (const [i, [k, v]] of zh.entries()) if (!/^\d|^x\d/.test(v)) expect(v, k).not.toBe(en[i][1])
  })
  it('follow the register: no exclamation marks, straight quotes only in code, full-width punctuation in Chinese', () => {
    for (const [k, v] of [...en, ...zh]) expect(v, k).not.toMatch(/[!！]/)
    for (const [k, v] of zh) expect(v, k).not.toMatch(/[一-鿿][,.:;?]( |$)/)
  })
  it('say to-do and reminder, 待办 and 提醒, as the terms table fixes', () => {
    expect(todosEn.nav).toBe('To-dos')
    expect(todosZhCN.nav).toBe('待办')
    expect(todosEn.picker.emailOffOrganization).toBe('Email reminders are turned off for this organization.')
    expect(todosEn.page.line('Tue 22 Dec, 09:00')).toBe('Reminder: Tue 22 Dec, 09:00 · Only you can see this')
  })
})

describe('the notice of a reminder', () => {
  const item = (payload: Record<string, unknown>, ref = 'SP1') =>
    describeNotification({
      id: '1',
      kind: 'todo',
      ref,
      payload,
      at: '2026-12-22T01:00:00Z',
      read: false,
    })

  it('is in the notification kinds, with a filter in both languages', () => {
    expect(kinds).toContain('todo')
    expect(notifyEn.filters.todo).toBeTruthy()
    expect(notifyZhCN.filters.todo).toBeTruthy()
  })
  it('has the design’s title and body in both languages', () => {
    expect(notifyEn.items.todo.title('Pay rent')).toBe('Reminder: Pay rent')
    expect(notifyZhCN.items.todo.title('交水电费')).toBe('提醒：交水电费')
    expect(notifyEn.items.todo.body('Home', 'Tue 22 Dec, 09:00')).toBe('Home · Tue 22 Dec, 09:00')
    expect(notifyZhCN.items.todo.body('家', '12月22日周二 09:00')).toBe('家 · 12月22日周二 09:00')
    expect(notifyEn.items.todo.late).toBe('Sent late because the server was unavailable.')
    expect(notifyZhCN.items.todo.late).toBe('因服务器暂不可用，此提醒延后发送。')
    expect(notifyEn.items.todo.pageGone).toBe('This page was deleted.')
    expect(notifyZhCN.items.todo.pageGone).toBe('此页面已被删除。')
  })
  it('leads to the page, to the list when there is no page or it was deleted', () => {
    const base = { todo: '01FT', title: '交水电费', space: '家', page: '01FXPLAN04', at: '2026-12-22T01:00:00Z' }
    const d = item(base)
    expect(d.title).toBe(tn.items.todo.title('交水电费'))
    expect(d.to).toBe('/s/SP1/p/01FXPLAN04')
    expect(d.body).toContain('家 · ')
    expect(item({ ...base, space: '', page: '' }, '').to).toBe('/todos')
    const gone = item({ ...base, pageGone: true })
    expect([gone.to, gone.body]).toEqual(['/todos', tn.items.todo.pageGone])
    expect(item({ ...base, late: true }).body).toBe(tn.items.todo.late)
  })
})
