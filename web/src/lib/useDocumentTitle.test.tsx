import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { useDocumentTitle, useOverlayDocumentTitle } from './useDocumentTitle'

function Page({ title }: { title: string | null }) {
  useDocumentTitle(title)
  return null
}
function Overlay({ title }: { title: string }) {
  useOverlayDocumentTitle(title)
  return null
}
function Both({ page, overlay }: { page: string; overlay: string | null }) {
  return (
    <>
      <Page title={page} />
      {overlay !== null && <Overlay title={overlay} />}
    </>
  )
}

let root: Root | null = null
function render(node: ReactNode) {
  const el = document.createElement('div')
  document.body.append(el)
  const r = createRoot(el)
  root = r
  act(() => r.render(node))
  return { rerender: (next: ReactNode) => act(() => r.render(next)) }
}

afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.innerHTML = ''
  document.title = ''
})

describe('document title under an overlay', () => {
  it('shows the overlay title while it is open and the page title after it closes', () => {
    const r = render(<Both page="Recent" overlay={null} />)
    expect(document.title).toBe('Recent')
    r.rerender(<Both page="Recent" overlay="Profile · Settings" />)
    expect(document.title).toBe('Profile · Settings')
    r.rerender(<Both page="Recent" overlay={null} />)
    expect(document.title).toBe('Recent')
  })

  it('keeps the overlay title when the page behind changes its own, and shows the new one on closing', () => {
    const r = render(<Both page="Acme · Check" overlay="General · Settings" />)
    expect(document.title).toBe('General · Settings')
    r.rerender(<Both page="Acme new · Check" overlay="General · Settings" />)
    expect(document.title).toBe('General · Settings')
    r.rerender(<Both page="Acme new · Check" overlay={null} />)
    expect(document.title).toBe('Acme new · Check')
  })

  it('lets a page that replaces the one behind set its title as usual', () => {
    const r = render(<Both page="Recent" overlay="Profile · Settings" />)
    r.rerender(<Page title="Import" />)
    expect(document.title).toBe('Import')
  })

  it('follows the overlay title when its section changes', () => {
    const r = render(<Both page="Recent" overlay="Profile · Settings" />)
    r.rerender(<Both page="Recent" overlay="Preferences · Settings" />)
    expect(document.title).toBe('Preferences · Settings')
  })
})
