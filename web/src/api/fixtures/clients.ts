// The client a request says it is, as the fixtures read it: enough for what they keep, none of the server's strictness.

import type { Client } from '../types.ts'

export function clientOf(headers: Headers | null): Client | null {
  const m = /^(web|desktop|ios|android)\/(\S+) \(os (\w+)[^)]*?web ([^;)]+)\)/.exec(
    headers?.get('petalbook-client') ?? '',
  )
  if (!m) return null
  const [, platform, version, os, build] = m
  const ua = headers?.get('user-agent') ?? ''
  const browser =
    platform !== 'web'
      ? ''
      : /Firefox/.test(ua)
        ? 'firefox'
        : /Chrome/.test(ua)
          ? 'chrome'
          : /Safari/.test(ua)
            ? 'safari'
            : 'other'
  return { platform, os, browser, version: platform === 'web' || version === 'unknown' ? '' : version, build }
}
