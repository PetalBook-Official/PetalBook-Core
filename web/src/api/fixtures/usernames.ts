import { Refusal, rfc3339, type Ctx } from './kit.ts'

// A username as the server makes one from the display name (docs/api.md, "Usernames"). The number is drawn there
// and counts here, so a test knows what it gets.
export function madeUsername(users: readonly { username: string }[], name: unknown): string {
  const latin = String(name ?? '')
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-/, '')
    .slice(0, 20)
    .replace(/-$/, '')
  const stem = latin.length < 2 ? 'user' : latin
  for (let n = 10000; ; n++) {
    const made = `${stem}-${n}`
    if (!users.some((u) => u.username === made)) return made
  }
}

const RESERVED = ['admin', 'administrator', 'guest', 'local', 'petalbook', 'root', 'security', 'support', 'system']
const DAYS_30 = 30 * 86_400_000

// A username somebody chooses, for themselves or (byAdmin) for another: as the server checks it.
export function chooseUsername(c: Ctx, u: { id: string; username: string }, asked: unknown, byAdmin = false): string {
  const username = String(asked).trim().replace(/^@/, '').toLowerCase()
  const a = c.data.auth
  if (username === u.username) return username
  if (RESERVED.includes(username) || username.startsWith('deleted-'))
    throw new Refusal(400, 'username_reserved', 'This username is not available.')
  if (a.users.some((o) => o.id !== u.id && o.username === username))
    throw new Refusal(409, 'exists', 'That username is taken.')
  if (byAdmin) return username
  // The first change, of the username the server made, starts no wait.
  const last = a.usernameChanged[u.id]
  const next = (last ?? 0) + DAYS_30
  if (next > c.now())
    throw new Refusal(409, 'username_change_limit', 'You can change your username again later.', {
      nextAt: rfc3339(next),
    })
  a.usernameChanged[u.id] = last === undefined ? 0 : c.now()
  return username
}
