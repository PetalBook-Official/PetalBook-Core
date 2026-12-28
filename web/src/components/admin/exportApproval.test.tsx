// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { tg } from '@/i18n/manage'
import { tsg } from '@/i18n/safeguards'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { addPerson, asTenantAdmin, setSite } from '@/testing/adminScene'
import { ExportDialog } from './manage/ExportDialog'
import { TenantScope } from './TenantScope'

// An administrator's export of a person's data can wait for a second administrator (5.14 part 4): the dialog says so,
// leads to the approvals, and sends the same request again on a click.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const dialog = () => document.querySelector('[data-slot="export-dialog"]')
const button = (label: string) =>
  [...(dialog()?.querySelectorAll('button, a') ?? [])].find((b) => b.textContent?.trim() === label) ?? null
const posts = () => m!.requests.filter((r) => r.method === 'POST' && r.url === '/api/admin/exports')

async function open(approval: boolean) {
  m = await mount(
    <TenantScope tenant={null}>
      <ExportDialog request={{ user: '01FPAMYXXX' }} name="名 amy" onClose={() => {}} />
    </TenantScope>,
    {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        empty: true,
        data: (d) => {
          addPerson(d, 'amy')
          if (approval) setSite(d, 'admin.viewAs.approval', true)
        },
      },
      entries: ['/'],
    },
  )
}

describe('the export dialog, for a person’s data', () => {
  it('says a second administrator must approve, links to the approvals, and sends again on a click', async () => {
    await open(true)
    await settle(() => dialog() !== null, 'the dialog')
    await click(button(tg.exports.start))
    await settle(() => dialog()!.querySelector('[data-slot="export-waiting"]') !== null, 'the waiting message')
    expect(dialog()!.textContent).toContain(tsg.exportWaiting.body)
    const link = button(tsg.exportWaiting.link) as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe('/admin/users/approvals')
    // Not approved yet: the same answer.
    await click(button(tsg.exportWaiting.again))
    await settle(() => posts().length === 2, 'the second send')
    expect(dialog()!.querySelector('[data-slot="export-waiting"]')).not.toBeNull()
    m!.fx.data.admin.safeguards.approvals[0].state = 'approved'
    await click(button(tsg.exportWaiting.again))
    await settle(() => posts().length === 3, 'the third send')
    await settle(() => dialog()!.textContent!.includes(tg.exports.started(7)), 'the export started')
    expect(dialog()!.querySelector('[data-slot="export-waiting"]')).toBeNull()
    expect(posts().map((r) => r.body)).toEqual([posts()[0].body, posts()[0].body, posts()[0].body])
  })

  it('promises the personal space to a site administrator, and the organization’s spaces to an organization’s', async () => {
    await open(false)
    // The session decides which it is: the words are those of the site once it has been read.
    await settle(() => dialog()?.textContent?.includes(tg.exports.dialogHelpPerson) === true, 'the site wording')
    await m!.unmount()
    m = await mount(
      <TenantScope tenant={null}>
        <ExportDialog request={{ user: '01FPAMYXXX' }} name="名 amy" onClose={() => {}} />
      </TenantScope>,
      {
        signIn: true,
        fixtures: { mode: 'accounts', empty: true, data: (d) => (addPerson(d, 'amy'), asTenantAdmin(d)) },
        entries: ['/'],
      },
    )
    await settle(
      () => dialog()?.textContent?.includes(tg.exports.dialogHelpPersonOrg) === true,
      'the organization wording',
    )
    expect(dialog()!.textContent).not.toContain(tg.exports.dialogHelpPerson)
  })

  it('says that other people’s unsaved drafts are not included', async () => {
    await open(false)
    await settle(() => dialog() !== null, 'the dialog')
    expect(dialog()!.textContent).toContain('其他人未提交的草稿不包含在内。')
  })

  it('starts at once when no approval is asked', async () => {
    await open(false)
    await settle(() => dialog() !== null, 'the dialog')
    await click(button(tg.exports.start))
    await settle(() => dialog()!.textContent!.includes(tg.exports.started(7)), 'the export started')
  })
})
