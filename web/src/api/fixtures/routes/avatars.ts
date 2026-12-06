// People's pictures and organisations' logos (docs/api.md, "Avatars and brand icons"): the image as the body, kept as
// it came (the fixture does no decoding and no cropping: the server's centre crop is its own, and the pages show it
// with object-fit); `{"from": {"provider": "github"}}` takes a stand-in picture (the mock fetches nothing); removing
// goes back to the default. Every change gives the picture a new address.

import { Refusal, reply, type Ctx, type Route } from '../kit.ts'
import { colourOf, dropPicture, initialsOf, picture, setPicture } from '../data/avatars.ts'
import { current } from './auth.ts'

const me = (c: Ctx) => {
  const u = current(c.data.auth)
  if (!u) throw new Refusal(401, 'unauthenticated', 'sign in first')
  return u
}
const tenantOf = (c: Ctx) => {
  const t = c.data.admin.tenants.find((x) => x.id === c.params.id || x.slug === c.params.id)
  if (!t) throw new Refusal(404, 'not_found', 'No such tenant.')
  return t
}
const contentType = (c: Ctx) => c.headers?.get('content-type') ?? ''

// What a body is: the image, or (for a person) the JSON naming a connection.
function body(c: Ctx, from: boolean): { bytes?: Uint8Array; type?: string } {
  if (/json/i.test(contentType(c))) {
    if (!from || !c.body?.from) throw new Refusal(415, 'image_type', 'Send a PNG, JPEG, WebP or GIF image.')
    return {}
  }
  // No bytes at all (a test that only calls the route): the stand-in picture.
  if (!c.raw) return {}
  if (c.raw.length > 1 << 20) throw new Refusal(413, 'image_too_large', 'The image is too large.', { limit: 1 << 20 })
  return { bytes: c.raw, type: contentType(c) }
}

const image = (owner: 'users' | 'tenants') => (c: Ctx) => {
  const p = picture(c.data, owner, c.params.id)
  if (!p) throw new Refusal(404, 'not_found', 'No picture.')
  return Object.assign(reply(200), {
    bytes: p.bytes,
    headers: { 'Content-Type': p.type, 'Cache-Control': 'public, max-age=31536000, immutable' },
  })
}

export const avatarRoutes: Route[] = [
  ['GET', '/api/avatars/users/:id', image('users')],
  ['GET', '/api/avatars/tenants/:id', image('tenants')],
  [
    'PUT',
    '/api/account/avatar',
    (c) => {
      const u = me(c)
      const b = body(c, true)
      const before = u.avatar && 'url' in u.avatar ? u.avatar.url : undefined
      u.avatar = { url: setPicture(c.data, 'users', u.id, before, b.bytes, b.type) }
      return { avatar: u.avatar }
    },
  ],
  [
    'DELETE',
    '/api/account/avatar',
    (c) => {
      const u = me(c)
      dropPicture(c.data, 'users', u.id)
      u.avatar = { initials: initialsOf(u.name, u.username), colour: colourOf(u.id) }
    },
  ],
  [
    'PUT',
    '/api/admin/tenants/:id/logo',
    (c) => {
      const t = tenantOf(c)
      const b = body(c, false)
      t.logo = { url: setPicture(c.data, 'tenants', t.id, t.logo?.url, b.bytes, b.type) }
      return { logo: t.logo }
    },
  ],
  [
    'DELETE',
    '/api/admin/tenants/:id/logo',
    (c) => {
      const t = tenantOf(c)
      dropPicture(c.data, 'tenants', t.id)
      t.logo = null
    },
  ],
]
