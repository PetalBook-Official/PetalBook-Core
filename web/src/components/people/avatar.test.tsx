// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { Avatar, OrgLogo } from './Avatar'

// The picture of a person and the logo of an organisation: the image when there is one, else the default.

let root: Root | undefined
let host: HTMLElement | undefined
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
})
function show(node: React.ReactNode) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root!.render(node))
  return host
}

describe('Avatar', () => {
  it('shows the picture as a lazy, decorative image when a name is beside it', () => {
    const h = show(<Avatar id="u1" name="Tang Wei" avatar={{ url: '/api/avatars/users/u1?v=2' }} size={40} />)
    const img = h.querySelector('img')!
    expect(img.getAttribute('src')).toBe('/api/avatars/users/u1?v=2')
    expect(img.getAttribute('alt')).toBe('')
    expect(img.getAttribute('loading')).toBe('lazy')
    expect([img.getAttribute('width'), img.getAttribute('height')]).toEqual(['40', '40'])
  })

  it('names the person when it stands alone', () => {
    const h = show(<Avatar id="u1" name="Tang Wei" avatar={{ url: '/x?v=1' }} beside={false} />)
    expect(h.querySelector('img')!.getAttribute('alt')).toBe('Tang Wei')
    act(() => root!.render(<Avatar id="u1" name="Tang Wei" beside={false} />))
    expect(h.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('Tang Wei')
  })

  it('shows the initials on the colour the server sent, from the variables of both themes', () => {
    const h = show(<Avatar id="u1" name="Tang Wei" avatar={{ initials: 'TW', colour: 7 }} />)
    const el = h.querySelector<HTMLElement>('[data-slot="avatar"]')!
    expect(el.textContent).toBe('TW')
    expect(el.getAttribute('aria-hidden')).toBe('true')
    expect(el.style.background).toBe('var(--avatar-8-bg)')
    expect(el.style.color).toBe('var(--avatar-8-fg)')
  })

  it('makes the default as the server does when the list carries no avatar', () => {
    const h = show(<Avatar id="a" name="Tang Wei" />)
    const el = h.querySelector<HTMLElement>('[data-slot="avatar"]')!
    // colourOf("a") is 4 on the server.
    expect([el.textContent, el.getAttribute('data-colour')]).toEqual(['TW', '4'])
  })

  it('fits two Han characters in the circle: smaller type than one letter', () => {
    const size = (name: string) =>
      parseFloat(
        show(<Avatar id="x" name={name} size={40} />).querySelector<HTMLElement>('[data-slot="avatar"]')!.style
          .fontSize,
      )
    const one = size('王')
    const two = size('欧阳娜娜')
    expect(show(<Avatar id="x" name="欧阳娜娜" size={40} />).textContent).toBe('娜娜')
    // Two characters side by side, each 0.4 of the circle: 80% of its width.
    expect(two).toBe(16)
    expect(one).toBe(20)
  })

  it('falls back to the initials when the picture cannot be loaded', () => {
    const h = show(<Avatar id="u1" name="Tang Wei" avatar={{ url: '/gone?v=1' }} />)
    act(() => void h.querySelector('img')!.dispatchEvent(new Event('error')))
    expect(h.querySelector('img')).toBeNull()
    expect(h.querySelector('[data-slot="avatar"]')!.textContent).toBe('TW')
  })
})

describe('OrgLogo', () => {
  it('shows the logo, or the first letter, or the organisation icon', () => {
    const h = show(<OrgLogo logo={{ url: '/api/avatars/tenants/t1?v=1' }} name="Acme" />)
    expect(h.querySelector('img')!.getAttribute('src')).toBe('/api/avatars/tenants/t1?v=1')
    act(() => root!.render(<OrgLogo logo={null} name="acme" letter />))
    expect(h.querySelector('[data-slot="org-logo"]')!.textContent).toBe('A')
    act(() => root!.render(<OrgLogo name="Acme" />))
    expect(h.querySelector('[data-slot="org-logo"] svg')).not.toBeNull()
  })
})
