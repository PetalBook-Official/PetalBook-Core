// The product's terms that people type in the other language: what is typed is looked for under each name of its line.

import { termsZhCN } from '../terms/zh-CN.ts'
import { zhTWIfRead } from '../zhTW.ts'

const LINES: readonly (readonly [keyof typeof termsZhCN, ...string[]])[] = [
  ['passkey'],
  ['quota'],
  ['theme', 'appearance'],
  ['2fa', 'two-factor'],
  ['sso', 'single sign-on', 'saml'],
  ['token'],
  ['backup'],
  ['storage'],
  ['language'],
  ['font'],
  ['shortcut'],
  ['session'],
  ['invite', 'invitation'],
  ['mcp'],
  ['api'],
]
export const TERMS: readonly (readonly string[])[] = LINES.map((line) => [
  ...line,
  ...termsZhCN[line[0]],
  ...(zhTWIfRead.termsZhTW?.[line[0]] ?? []),
])
