// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { canSendOut, cutName, fileName, pageAttachments, sendOut } from './sendOut'
import { isShownName } from './fileTypes'

const at = { x: 0, y: 0, width: 1, height: 1 }
let fake: FakeShell | null = null
const browser = (share?: (data: ShareData) => Promise<void>) =>
  Object.defineProperty(navigator, 'share', { configurable: true, value: share })
afterEach(() => {
  fake?.remove()
  fake = null
  browser(undefined)
})

describe('sending', () => {
  it("goes through the browser's sheet where there is no shell, and a closed one says nothing", async () => {
    expect(canSendOut()).toBe(false)
    await expect(sendOut({ text: 'a', at })).resolves.toBe('failed')
    const share = vi.fn(async () => {})
    browser(share)
    expect(canSendOut()).toBe(true)
    await expect(sendOut({ title: '', url: 'https://x.example', at })).resolves.toBeNull()
    expect(share).toHaveBeenCalledWith({ title: undefined, url: 'https://x.example', text: undefined })
    browser(async () => {
      throw new DOMException('closed', 'AbortError')
    })
    await expect(sendOut({ text: 'a', at })).resolves.toBeNull()
    browser(async () => {
      throw new DOMException('no', 'NotAllowedError')
    })
    await expect(sendOut({ text: 'a', at })).resolves.toBe('failed')
  })

  it("never uses the web view's own in a shell", async () => {
    const share = vi.fn(async () => {})
    browser(share)
    fake = installFakeShell({ calls: [] })
    expect(canSendOut()).toBe(false)
    await expect(sendOut({ text: 'a', at })).resolves.toBe('failed')
    fake.remove()
    fake = installFakeShell({ calls: ['share.open'] })
    await expect(sendOut({ title: '长'.repeat(400), text: 'a', at })).resolves.toBeNull()
    expect((fake.calls[0]!.payload as { title: string }).title).toHaveLength(300)
    expect(share).not.toHaveBeenCalled()
  })
})

describe('a page as a file', () => {
  it('is named by its title, without what a name cannot hold, in at most 200 bytes', () => {
    expect(fileName(' ..计划: 一/二?. ', 'pdf')).toBe('计划  一 二.pdf')
    expect(fileName('///', 'md')).toBe('page.md')
    const long = fileName('长'.repeat(300), 'html')
    expect(new TextEncoder().encode(long).length).toBeLessThanOrEqual(200)
    expect(long.endsWith('长.html')).toBe(true)
  })

  it('lists what can be shown before every other file', () => {
    expect(['a.PNG', 'b.jpeg', 'c.svg', 'a.pdf', 'b.mp4'].every(isShownName)).toBe(true)
    expect(['c.heic', 'd.docx', 'e.zip', 'png'].some(isShownName)).toBe(false)
  })
})

describe('the attachments of a page', () => {
  it('are the files its text shows or links to, once each, under the words of the page', () => {
    const markdown = [
      '[报告](/assets/01A/9f.pdf) ![](pictures/a.png) [again](/assets/01A/9f.pdf)',
      '[page](Other.md) [web](https://x.example/a.pdf) [anchor](#a) ![照片](../p.jpg)',
      '[上级](..%2F..%2F..%2Fsecret.txt) [ref][r]\n\n[r]: /assets/01A/b.zip',
    ].join('\n\n')
    const files = pageAttachments(markdown, 's1', 'Notes')
    expect(files).toEqual([
      { path: '/api/spaces/s1/files/assets/01A/9f.pdf', name: '报告.pdf' },
      { path: '/api/spaces/s1/files/Notes/pictures/a.png', name: 'a.png' },
      { path: '/api/spaces/s1/files/p.jpg', name: '照片.jpg' },
      { path: '/api/spaces/s1/files/secret.txt', name: '上级.txt' },
      { path: '/api/spaces/s1/files/assets/01A/b.zip', name: 'ref.zip' },
    ])
    expect(files.some((f) => f.path.includes('..'))).toBe(false)
  })
})

describe('a long name in a list', () => {
  it('stays whole where two lines take it', () => {
    expect(cutName('2027 年第一季度新版本发布说明与各部门分工.pdf')).toBe(
      '2027 年第一季度新版本发布说明与各部门分工.pdf',
    )
    expect(cutName('a'.repeat(72))).toBe('a'.repeat(72))
  })

  it('loses its middle, and keeps its end and its extension', () => {
    const cut = cutName(`开头${'中'.repeat(60)}最终版.pdf`)
    expect(cut.startsWith('开头中')).toBe(true)
    expect(cut.endsWith('最终版.pdf')).toBe(true)
    expect(cut).toContain('…')
    // A full-width character takes the room of two.
    expect(cut.length).toBeLessThan(40)
    expect(cutName(`${'x'.repeat(200)}.tar.gz`).endsWith('x.tar.gz')).toBe(true)
  })

  it('is cut too where it has no extension', () => {
    expect(cutName('y'.repeat(200))).toHaveLength(72)
  })
})
