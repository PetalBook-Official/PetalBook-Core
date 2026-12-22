// How long a request may take (docs/design/connection.md, "Time limits"). A dead connection says nothing: without a
// limit the page would wait for as long as the browser does. A slow one is not cut off: what counts is that something
// arrives, not how much.

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

// read: anything asked. text: the text of a page. signIn: a code, a password or a passkey, which can be used once.
// signOut. write: every other change. upload: a file. long: what the server itself may take minutes for.
export type Kind = 'read' | 'text' | 'signIn' | 'signOut' | 'write' | 'upload' | 'long'

// In milliseconds. Tests shorten them.
export const limits = {
  // To the first byte of the answer.
  read: 15_000,
  // The one repeat of a read: a server that needs 20 s would never be waited for otherwise.
  readAgain: 60_000,
  // A read made while PetalBook is away.
  readAway: 10_000,
  text: 15_000,
  textPerByte: 1000 / 8192,
  textMost: 120_000,
  signIn: 30_000,
  signOut: 15_000,
  write: 60_000,
  long: 5 * 60_000,
  // A file, or a long text: without a byte on its way out, and for the answer once it is out.
  sending: 30_000,
  uploaded: 60_000,
  // Without a byte in either direction, this long is a reason to ask whether the server is there (lib/connection).
  silence: 5_000,
  // The body of an answer: a reserve that runs down, and that each KB received fills by a second, never above this.
  reserve: 10_000,
  // What an answer of the server with a 5xx waits before it is asked for once more; null: it is not.
  serverError: 1_000 as number | null,
}

// Texts and files from this size go out over XMLHttpRequest, which says how far they are.
export const LARGE = 64 * 1024

const SIGN_IN =
  /^\/(login|setup|password\/.+|email\/confirm|invites\/accept|account\/password|account\/passkeys\/(begin|finish)|session\/(verify|emergency|reverify)\/.+|auth\/.+|register(\/.*)?)$/
const LONG =
  /^\/(account\/export|admin\/bulk|admin\/exports|(admin\/)?spaces\/[^/]+\/(import|exports|reindex|storage(\/move)?|remote(\/.+)?|archive|restore|evict|size|move-tenant)|admin\/tenants\/[^/]+\/merge-into)$/
const PAGE_TEXT = /^\/spaces\/[^/]+\/pages\/[^/]+(\/draft)?$/
// Stored again by whoever holds the text (editor/saveController), once it has asked the server what it has.
const DRAFT = /^\/spaces\/[^/]+\/pages\/[^/]+\/(draft|commit)$/

// `path` is without its query; `body` is the value before it is JSON.
export function kindOf(method: Method, path: string, file: boolean, body: unknown): Kind {
  if (method === 'GET') return 'read'
  if (path === '/logout') return 'signOut'
  if (SIGN_IN.test(path)) return 'signIn'
  if (LONG.test(path)) return 'long'
  if (file) return 'upload'
  // A space made from a repository elsewhere is copied from there first.
  if (method === 'POST' && path === '/spaces' && (body as { storage?: unknown } | undefined)?.storage) return 'long'
  if (method !== 'PATCH' && PAGE_TEXT.test(path)) return 'text'
  return 'write'
}

// The server does not remember an import (docs/api.md, "Answers that never came"): sent twice, it is made twice.
const IMPORT = /^\/spaces\/[^/]+\/import$/

// Whether a request with no answer is sent once more by itself, with its id: not what can be used only once, not the
// drafts, and not an import.
export const sentAgain = (kind: Kind, path: string): boolean =>
  kind !== 'signIn' && kind !== 'signOut' && !DRAFT.test(path) && !IMPORT.test(path)

// What the app stores by itself, without anybody having pressed something: a draft, the preferences.
export const byItself = (method: Method, path: string): boolean =>
  (method === 'PUT' && /^\/spaces\/[^/]+\/pages\/[^/]+\/draft$/.test(path)) || (method === 'PATCH' && path === '/prefs')

// The writes that make one more of something each time. Every other one says how something is to be, and doing it again
// changes nothing.
const MAKES =
  /^\/(spaces|todos|drop|reports|feedback(\/uploads)?|invites|tenants|account\/tokens|admin\/(exports|plans|groups|users|invites|providers|tenants(\/[^/]+\/providers)?|tenant\/scim\/tokens)|spaces\/[^/]+\/(pages(\/[^/]+\/assets)?|exports))$/
export const makesAnother = (method: Method, path: string): boolean => method === 'POST' && MAKES.test(path)
// The writes that can take away what such a one made.
export const takesAway = (method: Method, path: string): boolean => method === 'DELETE' || /\/(batch|bulk)$/.test(path)

// How long until the first byte of the answer.
export function firstByte(kind: Kind, bytes: number, again: boolean, away: boolean): number {
  switch (kind) {
    case 'read':
      return again ? limits.readAgain : away ? limits.readAway : limits.read
    case 'text':
      return Math.min(limits.text + bytes * limits.textPerByte, limits.textMost)
    default:
      return limits[kind === 'upload' ? 'uploaded' : kind]
  }
}
