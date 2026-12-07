// A folder of plans with dates, for the calendar and the timeline of a view: a type with a start, an end and a due date,
// pages spread over the weeks around today (one day with more pages than a calendar day lists), and a view of each.
// Dates are counted from the day the mock starts, so there is always something on screen.

import type { PageMeta, SavedView } from '../../types.ts'
import { hash } from '../kit.ts'
import type { FixtureData } from './model.ts'

export const SCHEDULE_FOLDER = '日程'

const dayOf = (now: number, offset: number): string => {
  const d = new Date(now)
  d.setDate(d.getDate() + offset)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

interface Plan {
  title: string
  // Days from today.
  start?: number
  end?: number
  due?: number
  status: string
  icon?: string
  color?: string
}

const PLANS: Plan[] = [
  { title: '搬家准备', start: -9, end: 3, due: 3, status: '进行中', icon: 'package', color: 'orange' },
  { title: '整理照片', start: -2, end: 1, due: 1, status: '进行中', icon: 'image', color: 'teal' },
  { title: '读完《城南旧事》', start: 0, end: 6, due: 6, status: '计划', icon: 'book-open', color: 'blue' },
  { title: '交水电费', start: 2, due: 2, status: '计划' },
  { title: '牙医复诊', start: 2, end: 2, due: 2, status: '计划', icon: 'stethoscope', color: 'red' },
  { title: '给外婆打电话', start: 2, due: 2, status: '计划', icon: '📞' },
  { title: '预约年检', start: 2, due: 2, status: '计划' },
  { title: '买一把新伞', start: 2, due: 2, status: '计划', icon: 'umbrella' },
  { title: '年终总结', start: 5, end: 19, due: 19, status: '计划', icon: 'file-text', color: 'purple' },
  { title: '朋友聚餐', start: 8, due: 8, status: '计划', icon: 'utensils', color: 'amber' },
  { title: '冬至包饺子', start: 15, end: 15, due: 15, status: '计划', icon: 'soup' },
  { title: '年假出行', start: 21, end: 30, due: 21, status: '计划', icon: 'plane', color: 'green' },
  { title: '上月的账目', start: -20, end: -14, due: -14, status: '完成', icon: 'wallet' },
  // No start: a timeline counts it, a calendar has it on its due day.
  { title: '想去的展览', due: 4, status: '计划' },
]

export function seedSchedule(d: FixtureData, now: number = Date.now()): void {
  const space = d.spaces[0]
  if (!space || space.types.some((t) => t.name === 'plan')) return
  space.types.push({
    name: 'plan',
    title: '计划',
    rev: 'plan1',
    fields: [
      { key: 'status', title: '状态', kind: 'select', options: ['计划', '进行中', '完成'] },
      { key: 'start', title: '开始', kind: 'date' },
      { key: 'end', title: '结束', kind: 'date' },
      { key: 'due', title: '截止', kind: 'date' },
    ],
  })
  space.bindings.push({ folder: SCHEDULE_FOLDER, type: 'plan' })
  space.folders.push(SCHEDULE_FOLDER)
  PLANS.forEach((p, i) => {
    const id = `01FXPLAN${String(i + 1).padStart(2, '0')}`
    const meta: PageMeta = { id, title: p.title, created: dayOf(now, -30), type: 'plan', status: p.status }
    if (p.start !== undefined) meta.start = dayOf(now, p.start)
    if (p.end !== undefined) meta.end = dayOf(now, p.end)
    if (p.due !== undefined) meta.due = dayOf(now, p.due)
    if (p.icon) meta.icon = p.icon
    if (p.color) meta.color = p.color
    space.pages.push({
      id,
      folder: SCHEDULE_FOLDER,
      file: `${p.title}.md`,
      meta,
      body: `${p.title}\n`,
      updated: now - (i + 1) * 3_600_000,
    })
  })
  const views: SavedView[] = [
    { id: 'plan01', name: '日历', layout: 'calendar', date: 'due' },
    { id: 'plan02', name: '时间线', layout: 'timeline', start: 'start', end: 'end' },
    { id: 'plan03', name: '列表', layout: 'list' },
  ].map(
    (v) =>
      ({ filter: [], hidden: [], order: [], sort: '', group: '', date: '', start: '', end: '', ...v }) as SavedView,
  )
  space.views[`folder=${SCHEDULE_FOLDER}`] = { rev: hash(JSON.stringify(views)), views }
}
