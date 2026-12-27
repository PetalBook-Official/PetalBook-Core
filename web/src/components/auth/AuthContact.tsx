import { useAuthContact } from '@/api/hooks'
import { ContactLink } from '@/components/moderation/ContactLink'
import { Reveal } from '@/components/ui/motion'
import { useAuthTenant } from '@/pages/auth/authTenant'
import { tmo } from '@/i18n/moderation'

// The contact address as a line of a page before the app, for one whose words refer to it (the content rules, the
// report page): the page's organization's, else the site's. A page places it as its `foot` (AuthLayout).
export function AuthContact() {
  const contact = useAuthContact(useAuthTenant())
  return (
    <Reveal open={!!contact}>
      <p className="text-center text-xs text-balance text-muted-foreground" data-slot="auth-contact">
        {tmo.contact.line} <ContactLink contact={contact} />
      </p>
    </Reveal>
  )
}
