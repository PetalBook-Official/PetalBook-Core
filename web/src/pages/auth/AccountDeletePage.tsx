import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { api } from '@/api/client'
import { useAuthContact, useSession } from '@/api/hooks'
import { AuthContact } from '@/components/auth/AuthContact'
import { AuthFallback } from '@/components/auth/AuthFallback'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { DELETE_ACCOUNT_PATH } from '@/components/settings/sections'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { t } from '@/i18n'
import { tda } from '@/i18n/deleteAccount'
import { ts } from '@/i18n/signin'
import { ACCOUNT_DELETION_DAYS, APPLE_DELETION_DAYS } from '@/lib/accountDeletion'
import { loginUrl } from '@/lib/auth'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { useAuthTenant } from './authTenant'

// /account/delete (docs/api.md, "Deleting your own account", "Without the app"): signed in or not. The app stores are
// given this address, so it names the app, gives the steps and says what is deleted and what is kept. Nothing is asked
// for here: the account is deleted in its settings, after a sign-in. The contact address stands under it
// (AuthContact). Not offered in single-user mode.
export default function AccountDeletePage() {
  const session = useSession()
  const tenant = useAuthTenant()
  const contact = useAuthContact(tenant)
  // The site's privacy policy, as the sign-in page reads it: what is kept, and for how long, is said there in full.
  const site = useQuery({
    queryKey: ['register', tenant ?? ''],
    queryFn: ({ signal }) => api.registerInfo(tenant, signal),
    retry: false,
  })
  if (session.isPending) return <AuthFallback />
  if (session.data && session.data.mode !== 'accounts') return <NotFoundPage />
  const p = tda.page
  const signedIn = !!session.data?.user
  // A disabled account cannot delete itself: it asks, as who cannot sign in does.
  const restricted = !!session.data?.restricted
  const privacy = site.data?.privacyUrl ?? ''
  const to = signedIn ? DELETE_ACCOUNT_PATH : loginUrl(DELETE_ACCOUNT_PATH)
  return (
    <AuthLayout title={p.title} intro={p.intro} foot={<AuthContact />}>
      <div className="grid gap-4 text-sm select-text" data-slot="account-delete">
        <section className="grid gap-2">
          <h2 className="font-medium">{p.stepsTitle}</h2>
          <ol className="list-decimal space-y-1 pl-5">
            <li>{p.stepSignIn}</li>
            <li>{p.stepOpen(t.settings.title, t.settings.profile, tda.open)}</li>
            <li>{p.stepConfirm}</li>
          </ol>
        </section>
        <section className="grid gap-2">
          <h2 className="font-medium">{p.dataTitle}</h2>
          <p>{tda.intro}</p>
          <p>{tda.grace(ACCOUNT_DELETION_DAYS)}</p>
          <p>{tda.kept}</p>
          <p>{p.records}</p>
          <Reveal open={!!privacy}>
            <p>
              {p.periods}{' '}
              <a href={privacy} target="_blank" rel="noreferrer" className="text-brand underline underline-offset-4">
                {ts.terms.privacyLink}
              </a>
            </p>
          </Reveal>
        </section>
        <p className="text-muted-foreground">{p.apple(APPLE_DELETION_DAYS)}</p>
        <p className="text-muted-foreground">{p.cannot(!!contact)}</p>
      </div>
      {!restricted && (
        <Button nativeButton={false} render={<Link to={to} data-account-delete-go />}>
          {signedIn ? p.go : p.signIn}
        </Button>
      )}
    </AuthLayout>
  )
}
