// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import { siteBucket } from '@/api/fixtures/data/bucket'
import { adminOf } from '@/api/fixtures/data/scenes'
import type { FixtureServer } from '@/api/fixtures/server'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tc } from '@/i18n/console'
import { tb } from '@/i18n/bucket'
import { tt } from '@/i18n/tenants'
import { ts } from '@/i18n/storage'
import { addTenant, tenancyOn } from '@/testing/adminScene'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { openLine, savePage } from '@/testing/settingsPage'
import { formatBytes } from '@/lib/bytes'
import { AdminGate } from './AdminGate'
import SettingsRoute from '../settings/SettingsRoute'

// The site's bucket for attachments, in the site console under Storage: setting it with write-only keys, the check, the
// removal that waits for the spaces, the choice "in the site's bucket" that appears only with a bucket, and a space's move
// into it.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  toast.dismiss()
  await m?.unmount()
  m = undefined
})

const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
      <Route path="/settings/:section?" element={<SettingsRoute />} />
    </Routes>
  </SidebarProvider>
)
const text = () => document.body.textContent ?? ''
const slot = (s: string) => document.querySelector<HTMLElement>(`[data-slot="${s}"]`)
const button = (label: string, root: ParentNode = document) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)
const dialog = () => document.querySelector<HTMLElement>('[data-slot="bucket-dialog"]')
const field = (name: string) =>
  document.querySelector<HTMLInputElement>(`[data-slot="bucket-dialog"] form input[name="${name}"]`)
const value = (id: string) =>
  document.querySelector(`[data-setting-id="bucket:${id}"] [data-slot="setting-value"]`)?.textContent
// The form is in a dialog, behind "Set up" or "Edit".
async function openDialog(label: string) {
  await click(button(label))
  await settle(() => field('endpoint') !== null, 'the form')
}
const alert = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
const puts = () => m!.requests.filter((r) => r.method === 'PUT' && r.url === '/api/admin/storage/bucket')

async function open(scene: (d: FixtureServer['data']) => void = () => {}) {
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts', data: (d) => scene(d) },
    entries: ['/admin/storage/bucket'],
  })
  await settle(() => slot('site-bucket') !== null, 'the bucket part')
}
const withBucket = (d: FixtureServer['data'], extra: Parameters<typeof siteBucket>[0] = {}) => {
  d.admin.siteBucket.bucket = siteBucket(extra)
}

describe("the site's bucket part", () => {
  it('is a line of the site console’s connections, and not of an organization’s', async () => {
    const line = () => document.querySelector('[data-setting-id="storage:bucket"]')
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => void tenancyOn(d) },
      entries: ['/admin/storage/connections'],
    })
    await settle(() => line() !== null, 'the line')
    await m.unmount()
    let tenant = ''
    m = await mount(routes, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          tenancyOn(d)
          tenant = addTenant(d, 'acme', 'Acme').id
        },
      },
      entries: () => [`/admin/t/${tenant}/storage/connections`],
    })
    await settle(
      () => document.querySelector('[data-slot="admin-page-content"] [data-slot="skeleton"]') === null,
      'read',
    )
    await settle(() => text().includes(tc.tabs.storage.manage), 'the organization console')
    expect(line()).toBeNull()
  })

  it('has none to begin with: says so, and asks for the endpoint and the keys in a dialog', async () => {
    await open()
    expect(text()).toContain(tb.notSet)
    expect(text()).toContain(tb.none)
    expect(slot('current-bucket')).toBeNull()
    expect(document.querySelector('[data-slot="site-bucket"] input')).toBeNull()
    await openDialog(tb.setUp)
    expect(field('accessKey')).not.toBeNull()
    expect(field('secretKey')!.type).toBe('password')
    for (const name of ['endpoint', 'region', 'bucket', 'accessKey', 'secretKey'])
      expect(field(name)!.getAttribute('aria-required')).toBe('true')
    expect(button(tb.save)!.disabled).toBe(true)
  })

  it('asks before closing a dialog with something typed, and not one with nothing', async () => {
    await open()
    await openDialog(tb.setUp)
    await click(button(tb.cancel, dialog()!))
    await settle(() => dialog() === null, 'closed with no question')
    await openDialog(tb.setUp)
    await type(field('endpoint')!, 'https://s3.example.com')
    await click(button(tb.cancel, dialog()!))
    await settle(() => alert() !== null, 'the question')
    expect(alert()!.textContent).toContain(tb.discard.title)
    await click(alert()!.querySelector('[data-answer="keep"]'))
    await settle(() => alert() === null, 'kept')
    expect(field('endpoint')!.value).toBe('https://s3.example.com')
    await click(button(tb.cancel, dialog()!))
    await settle(() => alert() !== null, 'the question')
    await click(alert()!.querySelector('[data-answer="discard"]'))
    await settle(() => dialog() === null, 'closed')
    expect(puts()).toHaveLength(0)
  })

  it('sets it with its keys, and does not show them again', async () => {
    await open()
    await openDialog(tb.setUp)
    await type(field('endpoint')!, 'https://s3.example.com')
    await type(field('region')!, 'eu-1')
    await type(field('bucket')!, 'petalbook')
    await type(field('prefix')!, 'pb/')
    await type(field('accessKey')!, 'AKIA-TEST')
    await type(field('secretKey')!, 'secret-test')
    await click(button(tb.save))
    await settle(() => slot('current-bucket') !== null && dialog() === null, 'the bucket')
    expect(JSON.parse(puts()[0].body!)).toEqual({
      endpoint: 'https://s3.example.com',
      region: 'eu-1',
      bucket: 'petalbook',
      prefix: 'pb/',
      pathStyle: false,
      accessKey: 'AKIA-TEST',
      secretKey: 'secret-test',
    })
    expect(slot('current-bucket')!.textContent).toContain(tb.states.ok)
    expect(value('accessKey')).toBe(tb.keySet)
    expect(value('secretKey')).toBe(tb.saved)
    // Set: the keys are not asked again and not in the page.
    await openDialog(tb.edit)
    expect(slot('keys-set')!.textContent).toContain(tb.keySet)
    expect(field('accessKey')).toBeNull()
    expect(text()).not.toContain('AKIA-TEST')
    expect(text()).not.toContain('secret-test')
  })

  it('asks for both keys, and says in the dialog what a bucket that fails its check was refused for', async () => {
    await open((d) => (d.admin.siteBucket.fails = 'The bucket could not be reached.'))
    await openDialog(tb.setUp)
    await type(field('endpoint')!, 'https://s3.example.com')
    await type(field('region')!, 'eu-1')
    await type(field('bucket')!, 'petalbook')
    await type(field('accessKey')!, 'AKIA-TEST')
    await click(button(tb.save))
    await settle(() => dialog()!.textContent!.includes(tb.keysRequired), 'the keys are required')
    expect(puts()).toHaveLength(0)
    await type(field('secretKey')!, 'secret-test')
    await click(button(tb.save))
    await settle(() => dialog()!.textContent!.includes('The bucket could not be reached.'), 'the reason')
    expect(dialog()!.textContent).toContain(tb.errors.bucket_check_failed)
    // What was typed is still there.
    expect(field('accessKey')!.value).toBe('AKIA-TEST')
    expect(slot('current-bucket')).toBeNull()
  })

  it('keeps the keys when only the place is edited, and sends new ones only when they are replaced', async () => {
    await open((d) => withBucket(d))
    await openDialog(tb.edit)
    expect(slot('keys-set')!.textContent).toContain(tb.keySet)
    expect(field('endpoint')!.value).toBe('https://s3.example.com')
    await type(field('prefix')!, 'other/')
    await click(button(tb.change))
    await settle(() => puts().length === 1, 'the save')
    expect(JSON.parse(puts()[0].body!)).toEqual({
      endpoint: 'https://s3.example.com',
      region: 'eu-1',
      bucket: 'petalbook',
      prefix: 'other/',
      pathStyle: true,
    })
    await settle(() => dialog() === null && value('prefix') === 'other/', 'the save to finish')
    await openDialog(tb.edit)
    await click(button(tb.replaceKeys))
    await settle(() => field('accessKey') !== null, 'the key fields')
    await type(field('accessKey')!, 'NEW-KEY')
    await type(field('secretKey')!, 'new-secret')
    await click(button(tb.change))
    await settle(() => puts().length === 2, 'the second save')
    expect(JSON.parse(puts()[1].body!)).toMatchObject({ accessKey: 'NEW-KEY', secretKey: 'new-secret' })
    await settle(() => dialog() === null, 'the key fields are gone')
  })

  it('shows the bucket: place, state, spaces, bytes and when it was checked; and the reason it fails', async () => {
    await open((d) =>
      withBucket(d, { spaces: 3, bytes: 5 * 1024 * 1024, state: 'failing', reason: 'Access was denied.' }),
    )
    const cur = slot('current-bucket')!
    expect(value('bucket')).toBe('petalbook')
    expect(value('prefix')).toBe('pb/')
    expect(value('region')).toBe('eu-1')
    expect(value('endpoint')).toBe('https://s3.example.com')
    expect(value('pathStyle')).toBe(tt.settings.on)
    expect(value('check')).toContain(tb.states.failing)
    expect(cur.getAttribute('data-state')).toBe('failing')
    expect(slot('bucket-reason')!.textContent).toContain('Access was denied.')
    expect(value('usage')).toContain(tb.spaces(3))
    expect(value('usage')).toContain(tb.bytes(formatBytes(5 * 1024 * 1024)))
  })

  it('checks it again', async () => {
    await open((d) => withBucket(d, { checkedAt: null, state: 'failing', reason: 'Access was denied.' }))
    expect(value('check')).toContain(tb.neverChecked)
    await click(button(tb.check))
    await settle(() => slot('current-bucket')!.getAttribute('data-state') === 'ok', 'the check passes')
    expect(m!.requests.some((r) => r.method === 'POST' && r.url === '/api/admin/storage/bucket/check')).toBe(true)
    await settle(() => slot('bucket-reason') === null, 'the reason gone')
  })

  it('cannot be removed while spaces keep attachments in it, and says so', async () => {
    await open((d) => withBucket(d, { spaces: 2 }))
    expect(button(tb.remove)!.disabled).toBe(true)
    expect(slot('remove-blocked')!.textContent).toBe(tb.removeBlocked(2))
  })

  it('is removed after a confirmation when no space is in it', async () => {
    await open((d) => withBucket(d))
    expect(button(tb.remove)!.disabled).toBe(false)
    await click(button(tb.remove))
    await settle(() => alert() !== null, 'the confirmation')
    await click(button(tb.removeConfirm, alert()!))
    await settle(() => slot('current-bucket') === null, 'the bucket is gone')
    expect(m!.requests.some((r) => r.method === 'DELETE' && r.url === '/api/admin/storage/bucket')).toBe(true)
    expect(text()).toContain(tb.none)
  })

  it('says it when the server holds the bucket for a space that moved in since the page was read', async () => {
    await open((d) => withBucket(d))
    m!.fx.data.admin.siteBucket.bucket!.spaces = 1
    await click(button(tb.remove))
    await settle(() => alert() !== null, 'the confirmation')
    await click(button(tb.removeConfirm, alert()!))
    await settle(() => alert()!.textContent!.includes(tb.removeFailed), 'the refusal')
    expect(alert()!.textContent).toContain(tb.errors.in_use)
  })
})

describe('where attachments go (storage.assets)', () => {
  const settingsRow = () => document.querySelector<HTMLElement>('[data-slot="setting-row"][data-key="storage.assets"]')
  const options = () =>
    [
      ...settingsRow()!.querySelectorAll<HTMLSelectElement>(
        `select[aria-label="${tt.settings.names['storage.assets']}"] option`,
      ),
    ].map((o) => o.value)

  async function openSettings(scene: (d: FixtureServer['data']) => void) {
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => scene(d) },
      entries: ['/admin/storage/settings'],
    })
    await settle(() => settingsRow() !== null, 'the setting')
    await openLine('site:storage.assets')
  }

  it('offers the bucket only while the site has one', async () => {
    await openSettings(() => {})
    await settle(() => m!.requests.some((r) => r.url === '/api/admin/storage/bucket'), 'the site was asked')
    expect(options()).toEqual(['space', 'repository'])
    await m!.unmount()
    await openSettings((d) => withBucket(d))
    await settle(() => options().includes('bucket'), 'the bucket option')
    expect(options()).toEqual(['space', 'repository', 'bucket'])
    const words = tt.settings.choices['storage.assets']
    expect([...settingsRow()!.querySelectorAll('select option')].map((o) => o.textContent)).toContain(words.bucket)
  })

  it('writes the bucket as the site’s default', async () => {
    await openSettings((d) => withBucket(d))
    await settle(() => options().includes('bucket'), 'the bucket option')
    const select = settingsRow()!.querySelector<HTMLSelectElement>('select')!
    await type(select, 'bucket')
    await savePage()
    await settle(
      () => m!.requests.some((r) => r.method === 'PUT' && r.url === '/api/admin/settings/storage.assets'),
      'the write',
    )
    expect(JSON.parse(m!.requests.find((r) => r.method === 'PUT' && r.url.endsWith('/storage.assets'))!.body!)).toEqual(
      {
        value: 'bucket',
      },
    )
  })
})

describe('a space and the bucket', () => {
  const panel = () => document.querySelector<HTMLElement>('[data-slot="assets-dialog"]')
  const here = () => panel()?.textContent ?? ''
  async function openSync(scene: (d: FixtureServer['data']) => void, follow = true) {
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => scene(d) },
      entries: (server) => {
        const req = adminOf(server)
        const space = server.data.spaces[0].info.id
        localStorage.setItem('pb.space', space)
        if (follow)
          req('PUT', `/api/spaces/${space}/remote`, {
            url: 'https://github.com/kazuhahub/wiki.git',
            credential: { type: 'token', token: 'x' },
          })
        return ['/settings/sync']
      },
    })
    await settle(() => slot('assets-row') !== null, 'the sync settings')
    await click(slot('assets-row')!.querySelector('button'))
    await settle(() => panel() !== null, 'the attachments')
  }

  it('offers no move to the bucket for a space that follows no remote, though the site has one', async () => {
    await openSync((d) => withBucket(d), false)
    await settle(() => m!.requests.some((r) => r.url === '/api/settings'), 'the settings were read')
    expect(slot('bucket-offer')).toBeNull()
    expect(here()).not.toContain(ts.assets.bucket.move)
  })

  it('names the bucket in the move-back confirmation, and the attachment repository otherwise', async () => {
    await openSync((d) => withBucket(d), true)
    await settle(() => slot('bucket-offer') !== null, 'the offer')
    await click(button(ts.assets.bucket.moveStart, panel()!))
    await settle(() => alert() !== null, 'the confirmation')
    await click(button(ts.assets.bucket.moveStart, alert()!))
    await settle(() => slot('in-bucket') !== null, 'in the bucket')
    const space = m!.fx.data.spaces[0].info.id
    m!.fx.data.area.remotes[space].assets!.move = {
      direction: 'in',
      state: 'done',
      files: 1,
      filesDone: 1,
      bytes: 3,
      bytesDone: 3,
      error: '',
    }
    await m!.qc.invalidateQueries()
    await settle(() => button(ts.assets.moveBackStart, panel()!) !== undefined, 'the way back')
    await click(button(ts.assets.moveBackStart, panel()!))
    await settle(() => alert() !== null, 'the confirmation')
    expect(alert()!.textContent).toContain(ts.assets.bucket.backConfirmHelp)
    expect(alert()!.textContent).not.toContain(ts.assets.moveBackConfirmHelp)
  })

  it('offers the move to the bucket only while the site has one', async () => {
    await openSync(() => {})
    expect(here()).not.toContain(ts.assets.bucket.move)
  })

  it('moves the attachments to the bucket after a confirmation, and back', async () => {
    await openSync((d) => withBucket(d))
    await settle(() => slot('bucket-offer') !== null, 'the offer')
    expect(here()).toContain(ts.assets.bucket.move)
    await click(button(ts.assets.bucket.moveStart, panel()!))
    await settle(() => alert() !== null, 'the confirmation')
    await click(button(ts.assets.bucket.moveStart, alert()!))
    await settle(() => slot('assets-progress') !== null, 'the progress')
    const post = m!.requests.find((r) => r.method === 'POST' && r.url.endsWith('/remote/assets/move'))!
    expect(JSON.parse(post.body!)).toEqual({ to: 'bucket' })
    expect(slot('in-bucket')!.textContent).toContain(ts.assets.bucket.badge)
    // The server finishes the move; the page reads it again, and now offers the way back.
    const space = localStorage.getItem('pb.space') ?? m!.fx.data.spaces[0].info.id
    const a = m!.fx.data.area.remotes[space].assets!
    a.move = { direction: 'in', state: 'done', files: 1, filesDone: 1, bytes: 3, bytesDone: 3, error: '' }
    await m!.qc.invalidateQueries()
    await settle(() => button(ts.assets.moveBackStart, panel()!) !== undefined, 'the way back')
    expect(button(ts.assets.bucket.moveStart, panel()!)).toBeUndefined()
  })
})
