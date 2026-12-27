import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAuthContact, useSession } from '@/api/hooks'
import type { ReportKind } from '@/api/types'
import { AuthContact } from '@/components/auth/AuthContact'
import { AuthFallback } from '@/components/auth/AuthFallback'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { ReportDialog } from '@/components/moderation/ReportDialog'
import { useReportAvailable } from '@/components/moderation/useReportAvailable'
import { Button, buttonVariants } from '@/components/ui/button'
import { loginUrl } from '@/lib/auth'
import { useAuthTenant } from '@/pages/auth/authTenant'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { tmo } from '@/i18n/moderation'

// The public page named in `?page=`: a path under /p/, without query or fragment, as the server takes it. '' when
// there is none.
export function publicPath(value: string | null): string {
  const path = (value ?? '').split(/[?#]/)[0]
  return /^\/p\/[^/]+(\/|$)/.test(path) && path.length <= 1000 ? path : ''
}

// /report (docs/api.md, "Reports and content rules"): where the "Report" link of a public page leads. A signed-in
// person reports the page or its publisher; a signed-out visitor is told how to reach the administrators (the contact
// address under the page) and to sign in. Reports by visitors come later.
export default function ReportPage() {
  const session = useSession()
  const [params] = useSearchParams()
  const page = publicPath(params.get('page'))
  const contact = useAuthContact(useAuthTenant())
  const available = useReportAvailable()
  const [kind, setKind] = useState<Extract<ReportKind, 'public_page' | 'publisher'> | null>(null)
  if (session.isPending) return <AuthFallback />
  if (session.data && session.data.mode !== 'accounts') return <NotFoundPage />
  const p = tmo.reportPage
  const signedIn = !!session.data?.user
  return (
    <AuthLayout title={p.title} foot={<AuthContact />}>
      <div className="grid gap-3 text-sm" data-slot="report-page">
        {!page && <p>{p.noPage}</p>}
        {page && <p className="break-all text-muted-foreground">{p.page(page)}</p>}
        {page && signedIn && available && (
          <>
            <p>{p.signedIn}</p>
            <Button type="button" onClick={() => setKind('public_page')}>
              {tmo.report.publicPage}
            </Button>
            <Button type="button" variant="outline" onClick={() => setKind('publisher')}>
              {tmo.report.publisher}
            </Button>
          </>
        )}
        {page && !signedIn && (
          <>
            <p>{contact ? p.signedOut : p.signedOutNoContact}</p>
            <Link to={loginUrl(`/report?page=${encodeURIComponent(page)}`)} className={`${buttonVariants()} touch-hit`}>
              {p.signIn}
            </Link>
          </>
        )}
      </div>
      {signedIn && (
        <Link
          to="/"
          className="inline-flex min-h-11 items-center self-center text-sm text-brand underline underline-offset-4"
        >
          {p.back}
        </Link>
      )}
      {kind && <ReportDialog target={{ kind, url: page }} onClose={() => setKind(null)} />}
    </AuthLayout>
  )
}
