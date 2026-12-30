// The number of a refused request on an error card, and what "Copy details" copies.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiErrorText } from '@/i18n/apiErrors'
import { ApiError } from '@/api/client'
import { webBuild } from '@/lib/clientInfo'
import { byText, click, installDomShims, mount, settle, type Mounted } from '@/testing/harness'
import { ErrorState } from './common'

installDomShims()
let page: Mounted | undefined
afterEach(async () => {
  await page?.unmount()
  page = undefined
  vi.unstubAllGlobals()
})

const refused = () =>
  Object.assign(new ApiError(500, 'internal', '出错了'), {
    request: '7K3M9QWX2A',
    at: Date.parse('2026-12-22T08:00:00Z'),
  })

describe('an error card', () => {
  it('shows the number small and copies number, time, client, build, code and status, and nothing else', async () => {
    const written: string[] = []
    vi.stubGlobal('navigator', {
      ...navigator,
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:1) Gecko/2010 Firefox/1',
      clipboard: { writeText: async (s: string) => void written.push(s) },
    })
    page = await mount(<ErrorState message="无法读取页面" error={refused()} />, { fixtures: true })
    const card = document.querySelector('[data-slot="error-state"]')!
    expect(card.querySelector('[data-slot="error-request"]')!.textContent).toContain('请求编号 7K3M9QWX2A')
    await click(byText('button', '复制详情'))
    await settle(() => written.length > 0, 'the copy')
    expect(written[0]).toBe(
      [
        '请求编号：7K3M9QWX2A',
        '时间：2026-12-22T08:00:00.000Z',
        '客户端：Firefox · Linux',
        `界面版本：${webBuild}`,
        '错误：internal（500）',
      ].join('\n'),
    )
  })

  it('has no line for an error without a number', async () => {
    page = await mount(<ErrorState message="无法读取页面" error={new ApiError(0, 'network', '断开了')} />, {
      fixtures: true,
    })
    expect(document.querySelector('[data-slot="error-request"]')).toBeNull()
  })

  it('offers no other try of what a newer version of the app made', async () => {
    const shown = (code: 'newer' | 'internal') => (
      <ErrorState message="无法读取" error={new ApiError(503, code, '无法读取')} onRetry={() => undefined} />
    )
    page = await mount(shown('internal'), { fixtures: true })
    expect(byText('button', '重试')).toBeTruthy()
    await page.unmount()
    page = await mount(shown('newer'), { fixtures: true })
    expect(document.querySelector('[data-slot="error-state"]')!.textContent).toBe(
      // Whatever the page says of a list that cannot be read, this says what helps.
      apiErrorText('newer', {}),
    )
  })
})
