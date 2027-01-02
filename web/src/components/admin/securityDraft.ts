// The captcha service's form: what is on screen, the patch it makes against what the server has, and where each refusal
// of the server belongs. Which forms ask for a captcha is a setting of its own (security/settings); it is written here
// only around a change of the service.

import type { SecurityStep } from '@/api/admin'
import { K } from '@/api/settingsFold'
import type { CaptchaContext, CaptchaCredentials, CaptchaProvider, SecuritySettings } from '@/api/types'

export const CONTEXTS: readonly CaptchaContext[] = ['login', 'invite', 'setup', 'forgot', 'register']

export interface Draft {
  provider: CaptchaProvider
  siteKey: string
  // null: not touched. "": clear the stored one. Anything else: the new secret.
  secret: string | null
}

export const draftOf = (s: SecuritySettings): Draft => ({
  provider: s.captcha.provider,
  siteKey: s.captcha.siteKey,
  secret: null,
})

// What to write, in an order the server accepts. Another third-party service's keys start empty, so the forms that ask
// for a captcha stop asking first, and ask again once the service and its keys are there.
export function buildSteps(server: SecuritySettings, d: Draft): SecurityStep[] {
  const steps: SecurityStep[] = []
  const providerChanged = d.provider !== server.captcha.provider
  const was = server.captcha.contexts
  const off = providerChanged && d.provider !== 'image' ? CONTEXTS.filter((c) => was[c].on) : []
  const contexts = (on: boolean) => ({ key: K.captchaContexts, value: Object.fromEntries(off.map((c) => [c, { on }])) })
  if (off.length) steps.push(contexts(false))
  if (providerChanged) steps.push({ key: K.captchaProvider, value: d.provider })
  if (d.provider !== 'image') {
    const credentials: CaptchaCredentials = {}
    if (d.siteKey !== (providerChanged ? '' : server.captcha.siteKey)) credentials.siteKey = d.siteKey
    if (d.secret !== null) credentials.secret = d.secret
    if (Object.keys(credentials).length) steps.push({ credentials })
  }
  if (off.length) steps.push(contexts(true))
  return steps
}

// A line of the page. Its refusal is shown in it.
export type Line = keyof Draft
const LINE_OF_CODE: Record<string, Line> = {
  captcha_site_key_required: 'siteKey',
  captcha_secret_required: 'secret',
  captcha_needs_public_url: 'provider',
}
// The line a refusal is about; undefined where that cannot be told (it then shows under the form).
export function lineOf(code: string, key?: string): Line | undefined {
  return LINE_OF_CODE[code] ?? (key === K.captchaProvider ? 'provider' : undefined)
}
