import { useEffect } from 'react'
import { Link } from 'react-router'
import { useAuthProviders, useSession } from '@/api/hooks'
import { AuthContact } from '@/components/auth/AuthContact'
import { AuthFallback } from '@/components/auth/AuthFallback'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { useAuthTenant } from '@/pages/auth/authTenant'
import { isPage } from '@/lib/linkAddress'
import { hostNav } from '@/lib/orgHost'
import { inShell } from '@/lib/shell'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { tmo } from '@/i18n/moderation'

// /rules (docs/api.md, "Reports and content rules"): the content rules, the same on every server, signed in or not.
// The contact address stands under them. Not offered in single-user mode. Where the site's administrators
// gave them a page of their own (docs/api.md, "Links"), this address forwards there: older links go on working.
export default function RulesPage() {
  const session = useSession()
  const tenant = useAuthTenant()
  // From the server itself, not from what was remembered: a forwarding cannot be taken back. Where the server cannot be
  // reached, the built-in rules are shown.
  const told = useAuthProviders(true, tenant)
  if (session.isPending) return <AuthFallback />
  if (session.data && session.data.mode !== 'accounts') return <NotFoundPage />
  if (told.isPending && !told.isPaused) return <AuthFallback />
  const url = told.data?.links.find((l) => l.kind === 'rules')?.url ?? ''
  if (isPage(url)) return <Forward url={url} />
  const r = tmo.rules
  const signedIn = !!session.data?.user
  return (
    <AuthLayout title={r.title} foot={<AuthContact />}>
      <div className="grid gap-2 text-sm select-text" data-slot="content-rules">
        <p>{r.intro}</p>
        <ul className="list-disc space-y-1 pl-5">
          {r.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <p className="text-muted-foreground">{r.outro}</p>
      </div>
      <Link
        to={signedIn ? '/' : tenant ? `/login?tenant=${encodeURIComponent(tenant)}` : '/login'}
        className="inline-flex min-h-11 items-center self-center text-sm text-brand underline underline-offset-4"
      >
        {signedIn ? r.back : r.signIn}
      </Link>
    </AuthLayout>
  )
}

// Without a history entry, so that "Back" does not come here again. An app shows another site in the system's browser and
// stays where it was: what is left in its window is the way there.
function Forward({ url }: { url: string }) {
  useEffect(() => hostNav.replace(url), [url])
  if (!inShell()) return <AuthFallback />
  return (
    <AuthLayout title={tmo.rules.title}>
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="inline-flex min-h-11 items-center self-center text-sm text-brand underline underline-offset-4"
      >
        {tmo.rules.title}
      </a>
    </AuthLayout>
  )
}
