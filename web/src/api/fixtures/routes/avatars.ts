// People's pictures and organizations' logos (docs/api.md, "Avatars and brand icons"): the image as the body, kept as
// it came (the fixture does no decoding and no cropping: the server's center crop is its own, and the pages show it
// with object-fit); `{"from": {"provider": "github"}}` takes a stand-in picture (the mock fetches nothing); removing
// goes back to the default. Every change gives the picture a new address.

import { Refusal, reply, type Ctx, type Route } from '../kit.ts'
import { colorOf, dropPicture, initialsOf, picture, setPicture } from '../data/avatars.ts'
import { current } from './auth.ts'
import { spaceOf } from './files.ts'
import { isIconName, isTextIcon } from '../../../lib/icons/check.ts'
import { isIconColor } from '../../../lib/icons/colors.ts'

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

const image = (owner: 'users' | 'tenants' | 'spaces') => (c: Ctx) => {
  const p = picture(c.data, owner, c.params.id)
  if (!p) throw new Refusal(404, 'not_found', 'No picture.')
  return Object.assign(reply(200), {
    bytes: p.bytes,
    // A space may be private: its icon is not for shared caches.
    headers: {
      'Content-Type': p.type,
      'Cache-Control': `${owner === 'spaces' ? 'private' : 'public'}, max-age=31536000, immutable`,
    },
  })
}

// A space's icon: JSON naming an emoji or a Lucide icon, or an image. Managers only, as the server has it.
function putIcon(c: Ctx) {
  const s = spaceOf(c)
  if (!s.info.permissions.includes('manage'))
    throw new Refusal(403, 'forbidden', 'You need the manage permission for this.', { permission: 'manage' })
  // A call made without headers (a test calling the server) that carries a body is JSON; none is the stand-in image.
  const json = /json/i.test(contentType(c)) || (!c.headers && !c.raw && Object.keys(c.body ?? {}).length > 0)
  if (json) {
    const { emoji, icon, color } = (c.body ?? {}) as { emoji?: unknown; icon?: unknown; color?: unknown }
    if ((typeof emoji === 'string') === (typeof icon === 'string'))
      throw new Refusal(400, 'invalid', 'Give an emoji or an icon, one of them.')
    if (typeof emoji === 'string' && (isIconName(emoji) || !isTextIcon(emoji)))
      throw new Refusal(400, 'invalid', 'An emoji is one emoji of at most 64 bytes.')
    if (typeof icon === 'string' && !isIconName(icon))
      throw new Refusal(400, 'invalid', 'An icon is the name of a Lucide icon the web app ships.')
    // A color is one of the eight and goes with an icon, not an emoji; "" or none is the color of the text.
    if (color !== undefined && color !== '' && (typeof emoji === 'string' || !isIconColor(color)))
      throw new Refusal(400, 'invalid', 'The color must be one of red, orange, amber, green, teal, blue, purple, pink.')
    dropPicture(c.data, 'spaces', s.info.id)
    s.info.icon =
      typeof emoji === 'string'
        ? { emoji }
        : isIconColor(color)
          ? { icon: icon as string, color }
          : { icon: icon as string }
    return { icon: s.info.icon }
  }
  const b = body(c, false)
  const before = s.info.icon && 'url' in s.info.icon ? s.info.icon.url : undefined
  s.info.icon = { url: setPicture(c.data, 'spaces', s.info.id, before, b.bytes, b.type) }
  return { icon: s.info.icon }
}

export const avatarRoutes: Route[] = [
  ['GET', '/api/avatars/users/:id', image('users')],
  ['GET', '/api/avatars/tenants/:id', image('tenants')],
  ['GET', '/api/avatars/spaces/:id', image('spaces')],
  ['PUT', '/api/spaces/:space/icon', putIcon],
  [
    'DELETE',
    '/api/spaces/:space/icon',
    (c) => {
      const s = spaceOf(c)
      if (!s.info.permissions.includes('manage'))
        throw new Refusal(403, 'forbidden', 'You need the manage permission for this.', { permission: 'manage' })
      dropPicture(c.data, 'spaces', s.info.id)
      s.info.icon = null
    },
  ],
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
      u.avatar = { initials: initialsOf(u.name, u.username), colour: colorOf(u.id) }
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
