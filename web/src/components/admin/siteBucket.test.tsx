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
import { savePage, openRows } from '@/testing/settingsPage'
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
const field = (name: string) =>
  document.querySelector<HTMLInputElement>(`[data-slot="site-bucket"] form input[name="${name}"]`)
const alert = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
const puts = () => m!.requests.filter((r) => r.method === 'PUT' && r.url === '/api/admin/storage/bucket')

async function open(scene: (d: FixtureServer['data']) => void = () => {}) {
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts', data: (d) => scene(d) },
    entries: ['/admin/storage/bucket'],
  })
  await settle(() => slot('site-bucket') !== null && field('endpoint') !== null, 'the bucket part')
}
const withBucket = (d: FixtureServer['data'], extra: Parameters<typeof siteBucket>[0] = {}) => {
  d.admin.siteBucket.bucket = siteBucket(extra)
}

describe("the site's bucket part", () => {
  it('is a tab of the site console, and not of an organization’s', async () => {
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => void tenancyOn(d) },
      entries: ['/admin/storage/manage'],
    })
    await settle(() => text().includes(tc.tabs.storage.bucket), 'the tab')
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
      entries: () => [`/admin/t/${tenant}/storage/manage`],
    })
    await settle(() => text().includes(tc.tabs.storage.manage), 'the organization console')
    expect(text()).not.toContain(tc.tabs.storage.bucket)
  })

  it('has none to begin with: says so and asks for the endpoint and the keys', async () => {
    await open()
    expect(text()).toContain(tb.none)
    expect(slot('current-bucket')).toBeNull()
    expect(field('accessKey')).not.toBeNull()
    expect(field('secretKey')!.type).toBe('password')
    expect(button(tb.save)!.disabled).toBe(true)
  })

  it('sets it with its keys, and does not show them again', async () => {
    await open()
    await type(field('endpoint')!, 'https://s3.example.com')
    await type(field('region')!, 'eu-1')
    await type(field('bucket')!, 'petalbook')
    await type(field('prefix')!, 'pb/')
    await type(field('accessKey')!, 'AKIA-TEST')
    await type(field('secretKey')!, 'secret-test')
    await click(button(tb.save))
    await settle(() => slot('current-bucket') !== null, 'the bucket')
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
    // Set: the keys are not asked again and not in the page.
    await settle(() => slot('keys-set') !== null, 'the keys are marked as set')
    expect(field('accessKey')).toBeNull()
    expect(text()).not.toContain('AKIA-TEST')
    expect(text()).not.toContain('secret-test')
  })

  it('asks for both keys, and says what a bucket that fails its check was refused for', async () => {
    await open((d) => (d.admin.siteBucket.fails = 'The bucket could not be reached.'))
    await type(field('endpoint')!, 'https://s3.example.com')
    await type(field('region')!, 'eu-1')
    await type(field('bucket')!, 'petalbook')
    await type(field('accessKey')!, 'AKIA-TEST')
    await click(button(tb.save))
    await settle(() => text().includes(tb.keysRequired), 'the keys are required')
    expect(puts()).toHaveLength(0)
    await type(field('secretKey')!, 'secret-test')
    await click(button(tb.save))
    await settle(() => text().includes('The bucket could not be reached.'), 'the reason')
    expect(text()).toContain(tb.errors.bucket_check_failed)
    expect(slot('current-bucket')).toBeNull()
  })

  it('keeps the keys when only the place is edited, and sends new ones only when they are replaced', async () => {
    await open((d) => withBucket(d))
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
    // The save's answer closes the key fields (in the same step that says it was
    // saved): wait for that before opening them.
    await settle(() => (document.body.textContent ?? '').includes(tb.saved), 'the save to finish')
    await click(button(tb.replaceKeys))
    await settle(() => field('accessKey') !== null, 'the key fields')
    await type(field('accessKey')!, 'NEW-KEY')
    await type(field('secretKey')!, 'new-secret')
    await click(button(tb.change))
    await settle(() => puts().length === 2, 'the second save')
    expect(JSON.parse(puts()[1].body!)).toMatchObject({ accessKey: 'NEW-KEY', secretKey: 'new-secret' })
    await settle(() => field('accessKey') === null, 'the key fields are gone')
  })

  it('shows the bucket: place, state, spaces, bytes and when it was checked; and the reason it fails', async () => {
    await open((d) =>
      withBucket(d, { spaces: 3, bytes: 5 * 1024 * 1024, state: 'failing', reason: 'Access was denied.' }),
    )
    const cur = slot('current-bucket')!
    expect(cur.textContent).toContain('petalbook / pb/')
    expect(cur.textContent).toContain('https://s3.example.com')
    expect(cur.getAttribute('data-state')).toBe('failing')
    expect(slot('bucket-reason')!.textContent).toContain('Access was denied.')
    expect(slot('bucket-counts')!.textContent).toContain(tb.spaces(3))
    expect(slot('bucket-counts')!.textContent).toContain(tb.bytes(formatBytes(5 * 1024 * 1024)))
  })

  it('checks it again', async () => {
    await open((d) => withBucket(d, { checkedAt: null, state: 'failing', reason: 'Access was denied.' }))
    expect(slot('bucket-counts')!.textContent).toContain(tb.neverChecked)
    await click(button(tb.check))
    await settle(() => slot('current-bucket')!.getAttribute('data-state') === 'ok', 'the check passes')
    expect(m!.requests.some((r) => r.method === 'POST' && r.url === '/api/admin/storage/bucket/check')).toBe(true)
    expect(slot('bucket-reason')).toBeNull()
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
      entries: ['/admin/settings/storage'],
    })
    await settle(() => settingsRow() !== null, 'the setting')
    await openRows()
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
