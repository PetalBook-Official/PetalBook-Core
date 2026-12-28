// Where an address written in a page points to (docs/api.md, "Files").
//
//   - with a scheme (`https:`, `data:`, `mailto:` ...), or starting with `//` or
//     `#`: not a file of the space, left alone;
//   - starting with `/`: a path from the root of the space;
//   - anything else: relative to the folder of the page.
//
// `.` and `..` are resolved, and `..` never goes above the root. The Markdown
// of the page keeps the address as written (`/assets/<id>/x.jpg`, which stays
// right when the page moves); only what the browser is asked to load is mapped.

import { API_BASE, fileUrl } from '@/api/client'
import { DEVICE_BASE } from '@/api/engine'
import { isHere } from './deviceSides'

export type Resolved = { kind: 'external'; url: string } | { kind: 'file'; path: string; suffix: string }

const SCHEME = /^[a-z][a-z0-9+.-]*:/i

// A segment as it is written in Markdown may be percent-encoded (`my%20file.png`);
// the path of the file is the decoded one. A segment that is not valid
// percent-encoding (`100%.png`) is taken literally.
function decodeSegment(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

export function resolveAddress(address: string, folder: string): Resolved {
  if (address === '' || SCHEME.test(address) || address.startsWith('//') || address.startsWith('#'))
    return { kind: 'external', url: address }
  // A query or fragment is not part of the path (`manual.pdf#page=3`).
  const cut = address.search(/[?#]/)
  const pathPart = cut < 0 ? address : address.slice(0, cut)
  const suffix = cut < 0 ? '' : address.slice(cut)
  const segments = pathPart.startsWith('/') ? [] : folder.split('/').filter(Boolean)
  for (const raw of pathPart.split('/')) {
    // Decoded first: `%2e%2e` is `..` and `a%2Fb` is two segments, and both must
    // be resolved here, so that what is asked for never leaves the space's files.
    for (const seg of decodeSegment(raw).split(/[/\\]/)) {
      if (seg === '' || seg === '.') continue
      if (seg === '..') segments.pop()
      else segments.push(seg)
    }
  }
  return { kind: 'file', path: '/' + segments.join('/'), suffix }
}

// What the browser should load or open for an address in a page of `folder`.
export function addressToUrl(space: string, folder: string, address: string): string {
  const r = resolveAddress(address, folder)
  return r.kind === 'external' ? r.url : fileUrl(space, r.path) + r.suffix
}

// The address of a file of a space as it is asked for now: the space may have gone from the server to the device since, or back.
const OF_SPACE = /^(?:\/device)?\/api\/spaces\/([^/]+)\/files\//
export function addressNow(url: string): string {
  const space = OF_SPACE.exec(url)?.[1]
  if (space === undefined) return url
  const base = isHere(decodeURIComponent(space)) ? DEVICE_BASE : API_BASE
  return base + url.slice(url.indexOf('/spaces/'))
}

// The extensions the files endpoint sends to be shown (`inlineTypes` in client/localapi/files.go). Everything else it
// sends to be saved.
const SHOWN = /\.(png|jpe?g|gif|webp|avif|svg|bmp|ico|mp3|m4a|ogg|wav|mp4|webm|mov|pdf|txt)$/i

/** Whether a file is one that is shown where it opens, by its name: a picture, sound, film, PDF or plain text. */
export const isShownFile = (path: string) => SHOWN.test(path)

// How a link to `url` opens. A file of the space that can only be saved is saved from the page the person is on (a new
// window for it would open empty and close again), under the name the server sends; anything else opens a new window.
export function linkOpening(url: string): { download: '' } | { target: '_blank' } {
  const path = url.split(/[?#]/, 1)[0]!
  const file = [`${API_BASE}/spaces/`, `${API_BASE}/shared/`, `${DEVICE_BASE}/spaces/`].some((at) =>
    path.startsWith(at),
  )
  const saved = file && path.includes('/files/') && !SHOWN.test(path)
  return saved ? { download: '' } : { target: '_blank' }
}

/** The space and the path of a file at `url`, an address below `base`; null for any other address. */
export function pathOfFile(url: string, base: string): { space: string; path: string } | null {
  const [, api, space, path] = /^((?:\/device)?\/api)\/spaces\/([^/]+)\/files(\/[^?#]+)/.exec(url) ?? []
  if (api !== base) return null
  return { space: decodeSegment(space!), path: path!.split('/').map(decodeSegment).join('/') }
}

/** The name the server or the engine sends with a file (`filename*`), or the last part of its address. */
export function nameOf(url: string, disposition: string): string {
  return decodeSegment(
    /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1] ?? url.split(/[?#]/, 1)[0]!.split('/').at(-1)!,
  )
}
