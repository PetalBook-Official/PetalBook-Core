import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import { copyInput } from './copyPage'

const fields = { title: ' Plan ', subtitle: '', source: [], tags: ['a'] }

describe('a copy of a page', () => {
  it('has the text, the fields as typed and the rest of the header, in the same folder and from no template', () => {
    expect(copyInput('Work', fields, { id: '1', title: 'Old', cover: 'assets/a.png', status: 'open' }, 'b')).toEqual({
      folder: 'Work',
      template: '',
      body: 'b',
      meta: { title: t.pageMenu.copyTitle('Plan'), tags: ['a'], cover: 'assets/a.png', status: 'open' },
    })
  })
  it('is not public, not dated as the first, and no copy of a conflict', () => {
    const header = { id: '1', created: '2026-01-01', publish: true, slug: 'plan', conflict_of: '2' }
    expect(copyInput('', { ...fields, title: '', tags: [] }, header, '').meta).toEqual({})
  })
  it('takes the header as it was typed in the source view', () => {
    const typed = { ...fields, others: { status: 'done' } }
    expect(copyInput('', typed, { status: 'open' }, '').meta).toMatchObject({ status: 'done' })
  })
})
