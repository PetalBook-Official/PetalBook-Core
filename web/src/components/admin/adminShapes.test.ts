import { describe, expect, it } from 'vitest'
import { ADMIN_SECTIONS } from '@/lib/urls'
import { navFor } from './adminNav'
import { DETAIL_SHAPE, SECTION_SHAPE, shapeOfPath, shapeOfSection } from './adminShapes'

// What a console page looks like before it is there (tabs or not, cards or a table, how wide) comes from one place, which
// the real frame (AdminRoute) and the loading shape (AdminPagePlaceholder) both read.

describe('the shape of the address', () => {
  it('the overview is cards, wide, with no tabs', () => {
    expect(shapeOfPath('/admin')).toEqual({ tabs: false, content: 'cards', wide: true, actions: false, detail: false })
    expect(shapeOfPath('/admin/home')).toEqual({
      tabs: false,
      content: 'cards',
      wide: true,
      actions: false,
      detail: false,
    })
  })
  it('the users are tabs and a table, wide', () => {
    expect(shapeOfPath('/admin/users')).toEqual({
      tabs: true,
      content: 'table',
      wide: true,
      actions: true,
      detail: false,
    })
    expect(shapeOfPath('/admin/users/invites')).toEqual({
      tabs: true,
      content: 'table',
      wide: true,
      actions: true,
      detail: false,
    })
  })
  it('a tenant scope is the same pages under /t/<id>, with no bar guessed from the address', () => {
    expect(shapeOfPath('/admin/t/acme/users')).toEqual(shapeOfPath('/admin/users'))
    expect(shapeOfPath('/admin/t/acme')).toEqual(shapeOfPath('/admin'))
    expect(shapeOfPath('/admin/t/acme/users').scoped).toBeUndefined()
  })
  it('the tenants list is a table; one tenant, and one person, is a detail page', () => {
    expect(shapeOfPath('/admin/tenants')).toEqual({
      tabs: true,
      content: 'table',
      wide: true,
      actions: true,
      detail: false,
    })
    expect(shapeOfPath('/admin/tenants/plans')).toEqual(shapeOfPath('/admin/tenants'))
    expect(shapeOfPath('/admin/tenants/01TNACMEXX/overview')).toEqual(DETAIL_SHAPE)
    expect(shapeOfPath('/admin/user/01USER/sessions')).toEqual(DETAIL_SHAPE)
  })
  it('a section of forms is narrow, the settings are a table, a section with settings has tabs', () => {
    expect(shapeOfPath('/admin/settings')).toMatchObject({ tabs: true, content: 'settings', wide: true })
    expect(shapeOfPath('/admin/mail')).toEqual({
      tabs: true,
      content: 'steps',
      wide: false,
      actions: false,
      detail: false,
    })
    expect(shapeOfPath('/admin/security')).toMatchObject({ tabs: true, wide: false })
  })
  it('only a page with something to add has an action; a detail page has a way back and a picture', () => {
    expect(shapeOfPath('/admin/spaces').actions).toBe(false)
    expect(shapeOfPath('/admin/groups').actions).toBe(true)
    expect(DETAIL_SHAPE).toMatchObject({ detail: true, actions: true })
    expect(shapeOfPath('/admin/users').detail).toBe(false)
  })
  it('an address that is no section is the overview', () => {
    expect(shapeOfPath('/admin/nothing')).toEqual(shapeOfPath('/admin'))
  })
})

describe('the shape the real navigation has', () => {
  for (const [name, site, org] of [
    ['the site', true, false],
    ['an organization', false, true],
  ] as const) {
    for (const s of navFor(site, org))
      it(`${s.key} in ${name} has the shape its address gets`, () => {
        const real = shapeOfSection(s.key, s.tabs)
        // Whether the strip of tabs shows depends on how many pages the console has; how wide the frame is and what it
        // is filled with do not.
        expect(real.wide).toBe(SECTION_SHAPE[s.key].wide)
        expect(real.content).toBe(SECTION_SHAPE[s.key].content)
        expect(real.actions).toBe(SECTION_SHAPE[s.key].actions)
        if (site) expect(real.tabs).toBe(SECTION_SHAPE[s.key].tabs)
      })
  }
  it('the daily text’s sources are a table where its settings are a form', () => {
    expect(shapeOfPath('/admin/daily/settings')).toMatchObject({ content: 'form' })
    expect(shapeOfPath('/admin/daily/sources')).toMatchObject({ content: 'table' })
  })
  it('every section has a shape', () => {
    for (const k of ADMIN_SECTIONS) expect(SECTION_SHAPE[k]).toBeDefined()
  })
})
