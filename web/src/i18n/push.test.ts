import { describe, expect, it } from 'vitest'
import en from '../../../client/push/texts/en-US.json'
import zh from '../../../client/push/texts/zh-CN.json'
import vectors from '../../../client/push/testdata/vectors.json'
import { PUSH_GROUPS } from '@/api/types'
import { describeNotification, noticesOf } from '@/components/notifications/notifyText'
import { lang } from './index'
import { notifyEn } from './notify/en-US'
import { notifyZhCN } from './notify/zh-CN'

// The sentences the server pushes (client/push/texts) are those of the bell: the same notice does not read differently
// on the screen of a phone. The page is in one language at a time; the other table has the same forms (a Go test).
describe('the texts of push', () => {
  const texts = { 'zh-CN': zh, 'en-US': en }[lang as 'zh-CN' | 'en-US']

  for (const [key, forms] of Object.entries(texts.details))
    it(`${key} reads as in the bell`, () => {
      const [kind, cond] = key.split(':') as [string, string?]
      const [field, value] = cond?.split('=') ?? []
      for (const form of forms as string[]) {
        const names = [...form.matchAll(/\{([A-Za-z]+)\}/g)].map((m) => [m[1]!, m[0]] as const)
        const payload = { ...Object.fromEntries(names), ...(field ? { [field]: value ?? true } : {}) }
        const item = { id: '1', kind, ref: '', payload, at: '2026-12-30T08:00:00Z', read: false }
        // A to-do is named as in a phone's reminder and an open page's notice, not as in the list.
        const said = kind === 'todo' ? noticesOf([item], 1, 1, true)[0]! : describeNotification(item)
        expect(said.title).toBe(form)
      }
    })

  it('and the settings have a name for every group', () => {
    for (const t of [en, zh]) expect(Object.keys(t.groups)).toEqual([...PUSH_GROUPS])
    for (const t of [notifyEn, notifyZhCN]) expect(Object.keys(t.push.groups)).toEqual([...PUSH_GROUPS])
  })
})

// The vectors the apps test themselves against (docs/api.md, "Push"), opened by another implementation than the one
// that wrote them.
describe('the sealed details', () => {
  const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
  const text = (s: string) => new TextEncoder().encode(s)
  const join = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((p) => [...p]))
  const b64 = (b: Uint8Array) =>
    btoa(String.fromCharCode(...b))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')
  const P256 = { name: 'ECDH', namedCurve: 'P-256' }

  async function derive(
    ikm: Uint8Array<ArrayBuffer>,
    salt: Uint8Array<ArrayBuffer>,
    info: Uint8Array<ArrayBuffer>,
    n: number,
  ) {
    const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
    return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, n * 8))
  }
  async function open(v: (typeof vectors)[number]): Promise<string | null> {
    const msg = bytes(v.sealed)
    if (msg.length < 86 + 17 || msg[20] !== 65 || msg.length - 86 > new DataView(msg.buffer).getUint32(16)) return null
    const [pub, from, salt] = [bytes(v.public), msg.slice(21, 86), msg.slice(0, 16)]
    const jwk = { kty: 'EC', crv: 'P-256', d: v.private, x: b64(pub.slice(1, 33)), y: b64(pub.slice(33)) }
    try {
      const own = await crypto.subtle.importKey('jwk', jwk, P256, false, ['deriveBits'])
      const sender = await crypto.subtle.importKey('raw', from, P256, false, [])
      const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: sender }, own, 256))
      const ikm = await derive(shared, bytes(v.auth), join(text('WebPush: info\0'), pub, from), 32)
      const cek = await derive(ikm, salt, join(text('Content-Encoding: aes128gcm\0')), 16)
      const iv = await derive(ikm, salt, join(text('Content-Encoding: nonce\0')), 12)
      const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt'])
      const full = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, msg.slice(86)))
      const end = full.findLastIndex((b) => b !== 0)
      return full[end] === 2 ? new TextDecoder().decode(full.slice(0, end)) : null
    } catch {
      return null
    }
  }

  it.each(vectors.map((v) => [v.name, v] as const))('%s', async (_, v) => {
    expect(await open(v)).toBe(v.plain)
  })
})
