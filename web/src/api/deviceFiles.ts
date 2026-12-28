// A file on its way to the engine in an app (docs/api.md, "A picture or a file"). It goes in parts, one after the other:
// Android's bridge takes text, of a bounded length, and no web view has to have a film in memory at once.

import { Lost } from './exchange'
import type { Method } from './limits'
import { randomId } from './writeIds'

/** The most bytes of a file in one request. */
export const PART = 2 << 20

function base64(bytes: Uint8Array): string {
  const some: string[] = []
  // (A call has room for so many arguments only.)
  for (let i = 0; i < bytes.length; i += 0x8000) some.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)))
  return btoa(some.join(''))
}

type Ask = (path: string, method: Method, body: unknown, patient?: boolean) => Promise<unknown>

/**
 * Hands `file` to the engine and adds it at `path` (`/spaces/…/pages/…/assets?name=`) with `method`, whose answer it gives. When the
 * answer to the last request is lost it is asked for again: the file may be there, and there may be no room for it a second
 * time. When another is lost, or the engine has the parts no more (`conflict`), all begins once more: a file that is there
 * already is not there twice.
 */
export async function fileToDevice(
  ask: Ask,
  space: string,
  path: string,
  file: Blob,
  method: Method = 'POST',
): Promise<unknown> {
  const uploads = `/spaces/${encodeURIComponent(space)}/uploads`
  // An attachment's name goes with its first part, so that a type the space does not take is refused before the rest.
  const name = /\/assets\?name=([^&]*)/.exec(path)?.[1]
  const once = async () => {
    const upload = randomId()
    for (let at = 0; at < file.size; at += PART) {
      const data = base64(new Uint8Array(await file.slice(at, at + PART).arrayBuffer()))
      const named = at === 0 && name !== undefined ? { name: decodeURIComponent(name) } : {}
      await ask(`${uploads}/${upload}`, 'PUT', { at, size: file.size, data, ...named })
    }
    // The engine looks at the whole file and writes it: that takes as long as it is.
    const add = () => ask(path, method, { upload, size: file.size }, true)
    return add().catch((e: unknown) => {
      if (e instanceof Lost) return add()
      throw e
    })
  }
  try {
    return await once()
  } catch (e) {
    if (!(e instanceof Lost) && (e as { code?: string }).code !== 'conflict') throw e
    return once()
  }
}
