import type { ReactNode } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { Reveal } from '@/components/ui/motion'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'
import { useAuthHelp } from '@/api/hooks'
import { linkHref } from '@/lib/siteLinks'
import { useAuthTenant } from '@/pages/auth/authTenant'
import { tm } from '@/i18n/mail'
import { tmo } from '@/i18n/moderation'

// The box a person ticks to make an account (docs/api.md, "Agreeing at sign-up"): always asked. It names the terms the
// server links, and without a terms link the content rules (the site's page of them, or /rules), beside the privacy policy when there is one.
export function Agreement({
  termsUrl,
  privacyUrl,
  checked,
  onChange,
  error,
}: {
  termsUrl: string
  privacyUrl: string
  checked: boolean
  onChange: (v: boolean) => void
  error?: string
}) {
  const tenant = useAuthTenant()
  const named = useAuthHelp(tenant).links.find((l) => l.kind === 'rules')
  const rules = linkHref({ kind: 'rules', url: named?.url ?? '' }, tenant)
  const link = (href: string, label: ReactNode) => (
    <a href={href} target="_blank" rel="noreferrer" className="text-brand underline underline-offset-4">
      {label}
    </a>
  )
  return (
    <div className="grid gap-1" data-slot="agreement">
      <label className={`${CHECK_LABEL} min-h-11 gap-x-3 text-sm`}>
        <Checkbox
          className={CHECK_LINE}
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-invalid={error ? true : undefined}
        />
        <span>
          {tm.register.accept} {termsUrl ? link(termsUrl, tm.register.terms) : link(rules, tmo.rules.name)}
          {privacyUrl && ` ${tm.register.and} `}
          {privacyUrl && link(privacyUrl, tm.register.privacy)}
        </span>
      </label>
      <Reveal open={!!error}>{error && <p className="text-xs text-destructive">{error}</p>}</Reveal>
    </div>
  )
}
