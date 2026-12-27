import { Link } from 'react-router'
import { useSession } from '@/api/hooks'
import { AuthContact } from '@/components/auth/AuthContact'
import { AuthFallback } from '@/components/auth/AuthFallback'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { useAuthTenant } from '@/pages/auth/authTenant'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { tmo } from '@/i18n/moderation'

// /rules (docs/api.md, "Reports and content rules"): the content rules, the same on every server, signed in or not.
// The contact address stands under them. Not offered in single-user mode.
export default function RulesPage() {
  const session = useSession()
  const tenant = useAuthTenant()
  if (session.isPending) return <AuthFallback />
  if (session.data && session.data.mode !== 'accounts') return <NotFoundPage />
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
