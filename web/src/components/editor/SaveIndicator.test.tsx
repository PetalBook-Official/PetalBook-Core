import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ApiError } from '@/api/client'
import { t } from '@/i18n'
import { SaveIndicator } from './SaveIndicator'

const failed = (e: Error) => ({ state: 'error' as const, error: e })
const noop = () => undefined

describe('SaveIndicator when the remote cannot be reached', () => {
  it('says the draft is safe on the server, not that saving failed', () => {
    const html = renderToStaticMarkup(
      <SaveIndicator
        snapshot={failed(
          new ApiError(
            503,
            'unavailable',
            '暂时连不上',
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            '远端仓库现在连不上',
          ),
        )}
        draftSafe
        kept
        onRetry={noop}
        onOpenConflict={noop}
      />,
    )
    expect(html).toContain('无法连接远端，草稿已保存在服务器')
    expect(html).toContain('远端仓库现在连不上')
    expect(html).not.toContain('保存失败')
  })
  it('says the text is still on this device when the server has not got it', () => {
    const html = renderToStaticMarkup(
      <SaveIndicator
        snapshot={failed(new ApiError(503, 'unavailable', 'x'))}
        draftSafe={false}
        kept
        onRetry={noop}
        onOpenConflict={noop}
      />,
    )
    expect(html).toContain('无法连接远端，内容仍在此设备上')
  })
  it.each(['unavailable', 'network', 'quota_exceeded', 'file_too_large'] as const)(
    'text the browser refused to keep is said to be on this page alone (%s)',
    (code) => {
      const html = renderToStaticMarkup(
        <SaveIndicator
          snapshot={failed(new ApiError(0, code, 'x'))}
          draftSafe={false}
          kept={false}
          onRetry={noop}
          onOpenConflict={noop}
        />,
      )
      expect(html).toContain(t.editor.save.notKept)
      expect(html).toContain(t.editor.save.notKeptHint)
    },
  )
  it('other errors keep their words', () => {
    const html = renderToStaticMarkup(
      <SaveIndicator
        snapshot={failed(new ApiError(500, 'internal', 'boom'))}
        draftSafe
        kept
        onRetry={noop}
        onOpenConflict={noop}
      />,
    )
    expect(html).toContain('保存失败')
  })
})
