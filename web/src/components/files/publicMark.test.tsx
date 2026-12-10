// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { tp } from '@/i18n/publish'
import { listShell, sender } from '@/testing/listKit'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'

// A public page carries a globe in lists (docs/api.md, "Public pages"): the state, never a button.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

describe('the globe of a public page in a list', () => {
  it('marks the public page and no other, with the same words as the page menu', async () => {
    m = await mount(listShell, {
      fixtures: { mode: 'accounts', empty: true },
      entries: (server) => {
        const send = sender(server)
        send('POST', '/folders', { path: '文案' })
        for (const title of ['甲', '乙'])
          send('POST', '/pages', { folder: '文案', meta: { title }, body: `${title}\n` })
        const space = server.data.spaces[0]
        space.publishing.section = { ...space.publishing.section, site: true, slug: 'team' }
        const first = space.pages.find((p) => p.meta.title === '甲')!
        first.meta.publish = true
        space.publishing.order = [first.id]
        return ['/s/default/f/文案']
      },
    })
    await settle(() => document.querySelector('[data-file-key^="p:"]') !== null, 'the listing')
    await settle(() => document.querySelectorAll('[data-slot="public-mark"]').length > 0, 'the globe')
    const marks = [...document.querySelectorAll('[data-slot="public-mark"]')]
    expect(marks).toHaveLength(1)
    expect(marks[0].getAttribute('aria-label')).toBe(tp.mark)
    const row = marks[0].closest('[data-file-key^="p:"]')!
    expect(row.textContent).toContain('甲')
    expect(row.textContent).not.toContain('乙')
  })
})
