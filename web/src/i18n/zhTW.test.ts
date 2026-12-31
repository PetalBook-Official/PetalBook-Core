// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The page as somebody with this choice of language gets it: the texts are chosen as the modules load.
const read = async (choice: string) => {
  localStorage.setItem('pb.lang', choice)
  vi.resetModules()
  const { readTexts, zhTW, zhTWIfRead } = await import('./zhTW.ts')
  await readTexts()
  return { zhTW, zhTWIfRead }
}

beforeEach(() => {
  localStorage.clear()
  vi.doUnmock('./zhTWTexts.ts')
})

describe('a page in Traditional Chinese', () => {
  it('has its texts, also for a reader in Hong Kong', async () => {
    for (const choice of ['zh-TW', 'zh-HK']) {
      await read(choice)
      const { t, content } = await import('./index.ts')
      const { zhTW } = await import('./zh-TW.ts')
      expect(content).toBe('zh-TW')
      expect(t.common).toEqual(zhTW.common)
    }
  })

  it('is in Simplified Chinese where the texts did not come', async () => {
    vi.doMock('./zhTWTexts.ts', () => {
      throw new Error('no network')
    })
    await read('zh-TW')
    const { t } = await import('./index.ts')
    const { zhCN } = await import('./zh-CN.ts')
    expect(t.common).toEqual(zhCN.common)
  })

  it('reads nothing of it for anybody else', async () => {
    for (const choice of ['zh-CN', 'en-US']) {
      const { zhTW, zhTWIfRead } = await read(choice)
      expect(Object.keys(zhTW)).toEqual([])
      expect(zhTWIfRead.homeZhTW).toBeUndefined()
    }
  })

  it('names a link of the site by its own name, else by the Simplified one', async () => {
    await read('zh-TW')
    const { linkName } = await import('@/lib/siteLinks')
    const names = { 'zh-CN': '状态', 'en-US': 'Status' }
    expect(linkName({ kind: 'own', names: { ...names, 'zh-TW': '狀態' } })).toBe('狀態')
    expect(linkName({ kind: 'own', names })).toBe('状态')
    expect(linkName({ kind: 'own', names: { 'zh-CN': '', 'en-US': 'Status' } })).toBe('Status')
  })

  it('greets on neither of the two days that are other dates in Taiwan', async () => {
    const { namesOn } = await import('@/lib/greeting')
    const [june, october, newYear] = [new Date(2026, 5, 1), new Date(2026, 9, 1), new Date(2026, 0, 1)]
    expect(namesOn(june, 'zh-CN')).toContain('childrensDay')
    expect(namesOn(october, 'zh-CN')).toContain('nationalDay')
    expect(namesOn(june, 'zh-TW')).not.toContain('childrensDay')
    expect(namesOn(october, 'zh-TW')).not.toContain('nationalDay')
    expect(namesOn(newYear, 'zh-TW')).toContain('newYear')
  })

  it("names no computer in a phone's local place", async () => {
    const { onDevice } = await import('./onDevice.ts')
    expect(onDevice({ a: '儲存在這台電腦', b: (n: number) => `本機的 ${n} 頁` }).a).toBe('儲存在此裝置')
    const { zhTW } = await import('./zh-TW.ts')
    expect(JSON.stringify(onDevice(zhTW))).not.toMatch(/電腦|本機/)
  })
})
