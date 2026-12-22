import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { api, ApiError, isConflict, setTermsNeeded, type TermsNeeded } from '@/api/client'
import { applySession, useSession } from '@/api/hooks'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { FormMessage, FormNotice } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { useNotice } from '@/lib/useNotice'
import { adoptCurrentTenantId, currentTenantId, HOME_TENANT } from '@/lib/currentTenant'
import { writeAddressOrg } from '@/lib/orgAddress'
import { activeTenantClient } from '@/lib/tenantClient'
import { t } from '@/i18n'
import { ts } from '@/i18n/signin'

const LINK =
  'inline-flex min-h-6 items-center text-sm text-primary underline underline-offset-4 hover:no-underline touch-hit-y [overflow-wrap:anywhere] pb-press active:opacity-60'

// A link to a page of the terms, opened beside the app so what the person is agreeing to stays on screen. A link
// the layer has not set is not shown.
function TermsLink({ href, label }: { href: string; label: string }) {
  if (href === '') return null
  return (
    <a className={LINK} href={href} target="_blank" rel="noopener noreferrer">
      {label}
      <span className="sr-only"> {ts.terms.opensNew}</span>
    </a>
  )
}

// The terms of a layer (the site's, or an organization's) that changed since the person agreed: the person sees this
// and nothing else, and can sign out. Agreeing records the version the refusal named; the app then asks again for what
// it was showing. The terms changing once more (409) shows the page again with the new version.
export default function TermsPage({ needed }: { needed: TermsNeeded }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const session = useSession()
  const [busy, setBusy] = useState(false)
  // Which button the wait is for: it alone shows it.
  const [asked, setAsked] = useState<'agree' | 'leave' | null>(null)
  const { text: error, attempt, stale, say: setError, hold, settle } = useNotice()
  const [changed, setChanged] = useState(false)

  const org =
    needed.layer === 'site' ? null : (session.data?.user?.tenants?.find((x) => x.id === needed.layer)?.name ?? '')
  const intro = org === null ? ts.terms.introSite : org === '' ? ts.terms.introOrgUnnamed : ts.terms.introOrg(org)

  // An organization's terms block only that organization: the person's home and their other organizations go on, so the
  // page offers them (not in a session that is one organization's alone, nor on an organization's own host).
  const user = session.data?.user
  const elsewhere =
    org === null || user?.scoped || session.data?.host
      ? []
      : [
          { id: HOME_TENANT, slug: null as string | null, name: t.tenantSwitcher.home },
          ...(user?.tenants ?? [])
            .filter((x) => x.state === 'active' && x.id !== needed.layer && !x.host)
            .map((x) => ({ id: x.id, slug: x.slug as string | null, name: x.name })),
        ]

  // What the page was in the middle of is asked again, in the site's cache and in the organization's.
  const again = () => {
    setTermsNeeded(null)
    void qc.invalidateQueries()
    void activeTenantClient()?.invalidateQueries()
  }

  const agree = async () => {
    setAsked('agree')
    setBusy(true)
    hold()
    try {
      await api.acceptTerms(needed.layer, needed.version)
      setChanged(false)
      again()
    } catch (e) {
      if (isConflict(e)) {
        // The terms are not the ones that were shown: any request the terms block says which are in force now.
        setChanged(true)
        settle()
        setBusy(false)
        await api.spaces().then(again, () => undefined)
        return
      }
      setError(e instanceof ApiError ? e.message : ts.terms.failed)
      setBusy(false)
    }
  }

  // Moves to another context as the switcher does: the address and the header name the target (the server accepts the
  // switch while this organization's terms are unmet because the request is made for the target), then the app asks
  // again for what it shows. If the target's own terms are due too, the next refusal shows this page for that layer.
  const goTo = async (place: { id: string; slug: string | null }) => {
    setAsked(null)
    const was = { id: currentTenantId(), slug: session.data?.user?.tenants?.find((x) => x.id === needed.layer)?.slug }
    setBusy(true)
    hold()
    adoptCurrentTenantId(place.id)
    writeAddressOrg(place.slug)
    try {
      await api.setSessionTenant(place.id)
    } catch (e) {
      adoptCurrentTenantId(was.id)
      writeAddressOrg(was.slug ?? null)
      setBusy(false)
      return setError(e instanceof ApiError ? e.message : ts.terms.failed)
    }
    again()
    navigate('/', { replace: true })
  }

  const signOut = async () => {
    setAsked('leave')
    setBusy(true)
    hold()
    let idp: string | null
    try {
      idp = await api.logout()
    } catch (e) {
      setBusy(false)
      return setError(e instanceof ApiError ? e.message : t.auth.failed)
    }
    applySession(qc, null)
    // A SAML identity provider's own logout comes next, and sends the browser back to the sign-in page.
    if (idp) return window.location.assign(idp)
    navigate('/login', { replace: true })
  }

  return (
    <AuthLayout title={ts.terms.title} intro={intro}>
      <div className="grid min-w-0 gap-1 rounded-lg border bg-muted/40 px-4 py-3" data-slot="terms">
        {needed.version !== '' && (
          <p className="text-sm font-medium [overflow-wrap:anywhere]" data-slot="terms-version">
            {ts.terms.version(needed.version)}
          </p>
        )}
        <TermsLink href={needed.termsUrl} label={ts.terms.termsLink} />
        <TermsLink href={needed.privacyUrl} label={ts.terms.privacyLink} />
      </div>
      {elsewhere.length > 0 && (
        <div className="grid gap-2" role="group" aria-label={ts.terms.elsewhere} data-slot="terms-elsewhere">
          <p className="text-sm text-muted-foreground">{ts.terms.elsewhereHelp}</p>
          <div className="flex flex-wrap gap-2">
            {elsewhere.map((p) => (
              <Button
                key={p.id}
                type="button"
                variant="secondary"
                className="max-w-full min-w-0"
                disabled={busy}
                data-place={p.id}
                onClick={() => void goTo(p)}
              >
                <span className="min-w-0 truncate">{p.name}</span>
              </Button>
            ))}
          </div>
        </div>
      )}
      <Reveal open={changed}>
        <FormMessage tone="info">{ts.terms.changedAgain}</FormMessage>
      </Reveal>
      <FormNotice attempt={attempt} stale={stale}>
        {error}
      </FormNotice>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          busy={busy && asked === 'agree' && ts.terms.agreeing}
          disabled={busy}
          onClick={() => void agree()}
        >
          {ts.terms.agree}
        </Button>
        <Button
          type="button"
          variant="outline"
          busy={busy && asked === 'leave' && ts.held.signingOut}
          disabled={busy}
          onClick={() => void signOut()}
        >
          {ts.held.signOut}
        </Button>
      </div>
    </AuthLayout>
  )
}
