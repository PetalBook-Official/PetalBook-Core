import type { ReactNode } from 'react'
import { useAuthContact, useSession } from '@/api/hooks'
import { Logo } from '@/components/brand/Logo'
import { LanguageToggle } from '@/components/layout/LanguageMenu'
import { ThemeToggle } from '@/components/layout/ThemeToggle'
import { useAuthTenant } from '@/pages/auth/authTenant'
import { ContactLink } from '@/components/moderation/ContactLink'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { t } from '@/i18n'
import { tmo } from '@/i18n/moderation'

// The frame of the pages that come before the app: sign in, first-run setup, invite, mail links, terms, consent. A
// quiet page with the product's mark and one card in the middle; on a phone the card is the page, full width.
// Controls inside are 44px high (a finger on a phone or tablet), whichever page puts them here.
export function AuthLayout({
  title,
  heading,
  intro,
  tagline,
  children,
}: {
  // The page's name, in the tab title; also the heading unless `heading` says it in more words.
  title: string
  heading?: string
  intro?: string
  // A line under the mark, in place of the product's name (the sign-in page says it in its heading).
  tagline?: string
  children: ReactNode
}) {
  // On an organization's own host the pages are that organization's: its name stands beside the app's.
  const org = useSession().data?.host?.name
  // The contact address of the organization the page is for (`?tenant=`, or the host's), else the site's.
  const contact = useAuthContact(useAuthTenant())
  useDocumentTitle(`${title} · ${org ? `${org} · ` : ''}${t.appName}`)
  return (
    <div
      data-slot="auth-shell"
      className="flex min-h-svh flex-col bg-card sm:bg-[radial-gradient(60rem_28rem_at_50%_-8rem,color-mix(in_oklch,var(--brand)_9%,transparent),transparent)] sm:bg-muted/50 dark:sm:bg-background"
    >
      <main className="flex w-full flex-1 flex-col items-center px-0 pt-6 pb-4 sm:justify-center sm:px-4 sm:pt-10">
        <div
          data-slot="auth-card"
          className="flex w-full max-w-[26rem] flex-col gap-5 px-4 pt-2 sm:rounded-2xl sm:border sm:bg-card sm:px-8 sm:py-8 sm:shadow-sm [&_[data-slot=input]]:h-10 [&_[data-slot=input]]:pointer-coarse:h-11 [&_[data-slot=button]]:pointer-coarse:min-h-11"
        >
          <div className="grid justify-items-center gap-3 text-center">
            <div className="flex flex-col items-center gap-2">
              <Logo className="size-10 rounded-xl" />
              <span className="text-sm font-medium text-muted-foreground">{tagline ?? t.appName}</span>
              {org && (
                <span className="max-w-full truncate text-xs text-muted-foreground" data-slot="auth-org">
                  {org}
                </span>
              )}
            </div>
            <div className="grid gap-1.5">
              <h1 className="text-xl font-semibold text-balance">{heading ?? title}</h1>
              {intro && <p className="text-sm text-balance text-muted-foreground">{intro}</p>}
            </div>
          </div>
          {children}
          {contact && (
            <p className="text-center text-xs text-balance text-muted-foreground" data-slot="auth-contact">
              {tmo.contact.line} <ContactLink contact={contact} />
            </p>
          )}
        </div>
      </main>
      <footer className="flex items-center justify-center gap-1 px-4 pt-2 pb-6">
        <LanguageToggle className="size-10" />
        <ThemeToggle className="size-10" />
      </footer>
    </div>
  )
}

// "— or —" between the password form and the other ways in (the passkey, single sign-on), or those words instead.
export function OrDivider({ label = t.auth.or }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden="true">
      <span className="h-px flex-1 bg-border" />
      {label}
      <span className="h-px flex-1 bg-border" />
    </div>
  )
}
