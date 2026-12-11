import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TriangleAlert } from 'lucide-react'
import { StatusBadge, type StatusTone } from './StatusBadge'

// A severity in the administration is drawn in the status colours, and never in the brand's.

const html = (tone: StatusTone, icon = false) =>
  renderToStaticMarkup(
    <StatusBadge tone={tone} icon={icon ? TriangleAlert : undefined}>
      Needs action
    </StatusBadge>,
  )

describe('StatusBadge', () => {
  it.each([
    ['danger', 'bg-danger-soft', 'text-danger-text'],
    ['warning', 'bg-warning-soft', 'text-warning-text'],
    ['info', 'bg-info-soft', 'text-info-text'],
    ['success', 'bg-success-soft', 'text-success-text'],
  ] as const)('draws %s in its soft background and its own text colour', (tone, bg, text) => {
    const out = html(tone)
    expect(out).toContain(bg)
    expect(out).toContain(text)
    expect(out).toContain(`data-tone="${tone}"`)
    expect(out).toContain('Needs action')
  })

  it('draws neutral without a status colour, and no tone in the petal colour or the error colour', () => {
    const out = html('neutral')
    expect(out).toContain('bg-secondary')
    for (const tone of ['danger', 'warning', 'info', 'success', 'neutral'] as const) {
      expect(html(tone)).not.toMatch(/(^|[\s"])(bg|text)-(brand|primary|destructive)/)
    }
  })

  it('puts an icon before the label and hides it from a screen reader', () => {
    const out = html('danger', true)
    expect(out.indexOf('<svg')).toBeGreaterThan(-1)
    expect(out.indexOf('<svg')).toBeLessThan(out.indexOf('Needs action'))
    expect(out).toContain('aria-hidden="true"')
    expect(html('danger')).not.toContain('<svg')
  })
})
