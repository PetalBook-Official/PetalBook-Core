import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { useAuthHelp, useSession } from '@/api/hooks'
import { Logo } from '@/components/brand/Logo'
import { AuthLinks } from '@/components/links/AuthLinks'
import { HelpLink } from '@/components/layout/HelpLink'
import { AuthPlace } from '@/components/auth/WaysReveal'
import { LanguageToggle } from '@/components/layout/LanguageMenu'
import { ThemeToggle } from '@/components/layout/ThemeToggle'
import { Rows, Steps, Swap } from '@/components/ui/motion'
import { dropCover, raiseCover } from '@/components/ui/cover'
import { contactHref } from '@/components/moderation/ContactLink'
import { useAuthTenant } from '@/pages/auth/authTenant'
import { keyboardUp } from '@/hooks/use-keyboard-open'
import { useAuthPlace, useStillPage } from '@/lib/stillPage'
import { cn } from '@/lib/utils'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { t } from '@/i18n'

// The frame of the pages that come before the app: sign in, first-run setup, invite, mail links, terms, consent. A
// quiet page with the product's mark and one card in the middle; on a phone the card is the page, full width, and what
// is in it stands in the middle all the same: the room above and below it is the same while there is enough.
// Controls inside are 44px high (a finger on a phone or tablet), whichever page puts them here.
export function AuthLayout({
  title,
  heading,
  intro,
  tagline,
  mark,
  waiting,
  step,
  depth,
  foot,
  children,
}: {
  // The page's name, in the tab title; also the heading unless `heading` says it in more words.
  title: string
  heading?: string
  intro?: string
  // A line under the mark, in place of the product's name (the sign-in page says it in its heading).
  tagline?: string
  // In place of the product's mark and the line under it (on the way to a provider: GoingMark).
  mark?: ReactNode
  // The page is not known yet (AuthFallback): the frame and the mark alone, with the room of the words.
  waiting?: boolean
  // Which of the page's stages this is, and how deep: the card moves from one to the next (ui/motion, Steps).
  step?: string
  depth?: number
  // What stands under everything else in the card.
  foot?: ReactNode
  children: ReactNode
}) {
  // On an organization's own host the pages are that organization's: its name stands beside the app's.
  const org = useSession().data?.host?.name
  // The site's help center; while there is none, the contact address of the organization the page is for (`?tenant=`, or
  // the host's), else the site's. Not asked for before the page is known: whose it is may not be known either.
  const { contact, links } = useAuthHelp(useAuthTenant(), !waiting)
  const center = links.find((l) => l.kind === 'help')
  const help = center?.url || contactHref(contact)
  // The administrators' own links are the sign-in page's alone.
  const own = useLocation().pathname === '/login' ? links.filter((l) => l.kind === 'own') : []
  useDocumentTitle(waiting ? null : `${title} · ${org ? `${org} · ` : ''}${t.appName}`)
  // Leaving for the app, a copy of the page stays over it until it is there; the next page of this kind has no need of it.
  const shell = useRef<HTMLDivElement>(null)
  const box = useStillPage()
  useAuthPlace(shell)
  useLayoutEffect(() => {
    const el = shell.current
    dropCover()
    return () => raiseCover(el)
  }, [])
  const place = useMemo(() => ({ shell, step }), [step])
  return (
    <div
      ref={shell}
      data-slot="auth-shell"
      data-box={box || undefined}
      // A press on a button leaves the keyboard where it is: the next step has a field too.
      onMouseDown={(e) => {
        if (keyboardUp() && (e.target as Element).closest('button')) e.preventDefault()
      }}
      className="flex min-h-svh flex-col bg-card sm:bg-[radial-gradient(60rem_28rem_at_50%_-8rem,color-mix(in_oklch,var(--brand)_9%,transparent),transparent)] sm:bg-muted/50 dark:sm:bg-background"
    >
      <div className="min-h-6 grow basis-0" aria-hidden="true" />
      <main className="@container/tiles flex w-full flex-col items-center px-0 sm:px-4">
        <Steps
          join="auth"
          pages
          step={step}
          depth={depth}
          data-slot="auth-card"
          className="flex w-full max-w-[26rem] flex-col gap-5 px-4 sm:rounded-2xl sm:border sm:bg-card sm:px-8 sm:py-8 sm:shadow-sm [&_[data-slot=input]]:h-10 [&_[data-slot=input]]:pointer-coarse:h-11 [&_[data-slot=button]]:pointer-coarse:min-h-11"
        >
          <div className={cn('grid justify-items-center text-center', mark && 'gap-3')}>
            {mark ?? (
              <div data-slot="auth-mark" className="grid">
                <div className="flex min-h-0 flex-col items-center gap-2 pb-3">
                  <span data-carry="mark">
                    <Logo className="size-10 rounded-xl" />
                  </span>
                  <span className="min-h-5 text-sm font-medium text-muted-foreground">
                    {waiting ? null : (tagline ?? t.appName)}
                  </span>
                  {org && (
                    <span className="max-w-full truncate text-xs text-muted-foreground" data-slot="auth-org">
                      {org}
                    </span>
                  )}
                </div>
              </div>
            )}
            <div className="grid gap-1.5">
              {waiting ? (
                <span className="h-7" />
              ) : (
                <h1 className="text-xl font-semibold text-balance">
                  <Swap on={heading ?? title}>{heading ?? title}</Swap>
                </h1>
              )}
              {intro && (
                <p className="text-sm text-balance text-muted-foreground">
                  <Swap on={intro}>{intro}</Swap>
                </p>
              )}
            </div>
          </div>
          <AuthPlace.Provider value={place}>{children}</AuthPlace.Provider>
          {foot}
        </Steps>
      </main>
      {/* (Its padding is the inner row's: as its own it would count as room and set the middle off. With links it is at least
          as high as they are: the page scrolls rather than have them over the card.) */}
      <footer
        className={cn(
          'flex grow basis-0 flex-col items-center justify-end',
          own.length > 0 ? 'min-h-auto' : 'min-h-18',
        )}
      >
        <AuthLinks links={own} />
        {/* (Rows: the "?" fades in when its address is known, and the others move over for it.) */}
        <Rows as="div" className="flex items-center gap-1 px-4 pt-2 pb-6">
          <LanguageToggle key="language" className="size-10" />
          <ThemeToggle key="theme" className="size-10" />
          {help && <HelpLink key="help" href={help} link={center} className="size-10" />}
        </Rows>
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
