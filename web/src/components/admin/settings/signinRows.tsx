// What the sign-in settings' lines say and ask beyond their value.

import { cn } from '@/lib/utils'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'
import { useId } from 'react'
import { Link } from 'react-router'
import { useSecuritySettings } from '@/api/admin'
import type { LoginMode, SecuritySettings, SiteSetting } from '@/api/types'
import { Radio } from '@/components/ui/radio'
import { NativeSelect } from '@/components/ui/native-select'
import { Reveal } from '@/components/ui/motion'
import { tsec } from '@/i18n/security'
import { tt } from '@/i18n/tenants'
import { CARD_EDGE } from '@/lib/density'
import type { RowExtra } from '../SettingsPanel'
import { useAdminPaths } from '../TenantScope'
import { useSettingsDraft } from './draft'
import { afterOf } from './signinOrder'

const MODES: readonly LoginMode[] = ['dual', 'sso_first', 'sso_redirect', 'local_only']
const ROLE_CHOICES: Record<'none' | 'admins' | 'members' | 'everyone', string[]> = {
  none: [],
  admins: ['admin'],
  members: ['member'],
  everyone: ['admin', 'member'],
}
const LIMIT_HELP: Record<string, string> = {
  'signin.perMinute': tsec.limits.perMinuteHelp,
  'signin.maxFailures': tsec.limits.maxFailuresHelp,
  'signin.maxAddressFailures': tsec.limits.maxAddressFailuresHelp,
  'sessions.maxDays': tsec.limits.sessionMaxHelp,
}

// A warning that stands under its line without anything being opened.
const NOTE = `mx-3 mb-2 rounded-md border bg-muted/40 px-3 py-2 text-xs break-words text-muted-foreground ${CARD_EDGE}`
const WARNING = `mx-3 mb-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs break-words text-destructive ${CARD_EDGE}`

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x))

function ModeList({
  value,
  disabled,
  onChange,
}: {
  value: unknown
  disabled: boolean
  onChange: (v: unknown) => void
}) {
  const name = useId()
  return (
    <div role="radiogroup" aria-label={tsec.login.mode} className="grid gap-1">
      {MODES.map((m) => (
        <label key={m} className={cn(CHECK_LABEL, 'min-h-11 cursor-pointer gap-x-2.5 py-1 text-sm')}>
          <Radio
            name={name}
            className={CHECK_LINE}
            checked={value === m}
            disabled={disabled}
            onChange={() => onChange(m)}
          />
          <span className="min-w-0">
            <span className="block [overflow-wrap:anywhere]">{tsec.login.modes[m].name}</span>
            <span className="block text-xs text-muted-foreground">{tsec.login.modes[m].help}</span>
          </span>
        </label>
      ))}
    </div>
  )
}

// None, administrators, members, or both. A stored list that is none of these stays a choice of its own.
function RoleSelect({
  value,
  stored,
  disabled,
  onChange,
}: {
  value: unknown
  stored: string[]
  disabled: boolean
  onChange: (v: unknown) => void
}) {
  const of = (roles: string[]) =>
    (Object.keys(ROLE_CHOICES) as (keyof typeof ROLE_CHOICES)[]).find((c) => same(ROLE_CHOICES[c], roles))
  const now = Array.isArray(value) ? (value as string[]) : []
  const own = of(stored) ? null : stored
  return (
    <NativeSelect
      aria-label={tsec.passkeys.requireRoles}
      value={of(now) ?? 'own'}
      disabled={disabled}
      onChange={(e) =>
        onChange(e.target.value === 'own' ? stored : ROLE_CHOICES[e.target.value as keyof typeof ROLE_CHOICES])
      }
    >
      {(Object.keys(ROLE_CHOICES) as (keyof typeof ROLE_CHOICES)[]).map((c) => (
        <option key={c} value={c}>
          {tsec.passkeys.roles[c]}
        </option>
      ))}
      {own && <option value="own">{rolesWords(own)}</option>}
    </NativeSelect>
  )
}

const rolesWords = (roles: string[]) =>
  roles.map((r) => tt.settings.choices['signin.passkeyRoles']?.[r] ?? r).join(', ')

function CaptchaLink() {
  const { path } = useAdminPaths()
  return (
    <Link to={path('security', 'captcha')} className="touch-hit text-sm underline underline-offset-4">
      {tsec.captcha.provider}
    </Link>
  )
}

// The server's notices about sign-in, above the lines.
export function SigninNotices() {
  const settings = useSecuritySettings().data
  if (!settings || settings.notices.length === 0) return null
  return (
    <div
      role="status"
      data-slot="security-notices"
      className={`max-w-2xl min-w-0 space-y-2 rounded-2xl border p-4 text-sm ${CARD_EDGE}`}
    >
      <h3 className="font-medium">{tsec.notices.title}</h3>
      <ul className="list-disc space-y-1 pl-5 break-words">
        {settings.notices.map((n, i) => (
          <li key={`${n.code}-${i}`}>
            {tsec.noticeFor(Object.hasOwn(tsec.notices, n.code) ? tsec.notices[n.code] : n.message, n.slug, n.field)}
          </li>
        ))}
      </ul>
    </div>
  )
}

// What each of the site's sign-in lines adds to a plain line. `all` are the site's settings, for the values the others
// have now.
export function useSigninRows(all: readonly SiteSetting[], on: boolean): (s: SiteSetting) => RowExtra | undefined {
  const security: SecuritySettings | undefined = useSecuritySettings(on).data
  const store = useSettingsDraft()?.store
  const stored = (key: string) => all.find((s) => s.key === key)?.site.value
  const typed = (key: string) => (store?.edit(`site:${key}`) as { value?: unknown } | undefined)?.value
  return (s) => {
    if (!on) return undefined
    const after = () => {
      const first = afterOf(s.key, { typed, stored })
      return first && `site:${first}`
    }
    const extra: RowExtra = { after, help: LIMIT_HELP[s.key] }
    switch (s.key) {
      case 'signin.mode':
        extra.editor = (value, write, disabled) => <ModeList value={value} disabled={disabled} onChange={write} />
        extra.words = (value) => tsec.login.modes[value as LoginMode]?.name ?? String(value)
        extra.below = () =>
          security && !security.login.ssoAvailable ? (
            <p role="status" className={NOTE} data-slot="no-provider">
              {tsec.login.noProvider(tsec.login.modes[security.login.effectiveMode].name)}
            </p>
          ) : null
        break
      case 'signin.ssoOnly':
        extra.help = tsec.login.ssoOnlyHelp
        extra.note = () =>
          security && security.passwordAdmins > 0 ? (
            <p className="text-xs text-muted-foreground" data-slot="password-admins">
              {tsec.login.passwordAdmins(security.passwordAdmins)}
            </p>
          ) : null
        extra.below = (value) => (
          <>
            {security && !security.login.ssoAvailable && value === true && (
              <p role="status" className={NOTE} data-slot="sso-only-not-in-effect">
                {tsec.login.ssoOnlyNotInEffect}
              </p>
            )}
            {security && security.passwordAdmins === 0 && (
              <p role="status" className={NOTE} data-slot="no-password-admin">
                {tsec.login.noPasswordAdmins}
              </p>
            )}
          </>
        )
        break
      case 'features.passkeys':
        extra.below = () =>
          security && !security.passkeys.available ? <p className={NOTE}>{tsec.passkeys.unavailable}</p> : null
        break
      case 'signin.passkeyRoles': {
        const list = (Array.isArray(s.site.value) ? s.site.value : []) as string[]
        extra.editor = (value, write, disabled) => (
          <RoleSelect value={value} stored={list} disabled={disabled} onChange={write} />
        )
        extra.words = (value) => {
          const now = (Array.isArray(value) ? value : []) as string[]
          const choice = (Object.keys(ROLE_CHOICES) as (keyof typeof ROLE_CHOICES)[]).find((c) =>
            same(ROLE_CHOICES[c], now),
          )
          return choice ? tsec.passkeys.roles[choice] : rolesWords(now)
        }
        extra.note = () =>
          security ? (
            <p className="text-xs text-muted-foreground" data-slot="passkeys-required">
              {tsec.passkeys.required(security.passkeys.required, security.passkeys.requiredWithout)}
            </p>
          ) : null
        break
      }
      case 'signin.lockout.scope':
        // The one choice that lets someone else keep a person out asks first, and stays warned about.
        extra.ask = (value) =>
          value === 'account' && s.site.value !== 'account'
            ? { title: tsec.lockout.confirmTitle, text: tsec.lockout.confirmHelp, confirm: tsec.lockout.confirm }
            : null
        extra.below = (value) => (
          <Reveal open={value === 'account'}>
            {value === 'account' ? (
              <p role="alert" className={WARNING} data-slot="scope-warning">
                {tsec.lockout.accountWarning}
              </p>
            ) : null}
          </Reveal>
        )
        break
      case 'captcha.contexts':
        extra.note = (_, message) => (message?.tone === 'error' ? <CaptchaLink /> : null)
        break
    }
    return extra
  }
}
