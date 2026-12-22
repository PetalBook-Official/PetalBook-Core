// Where people reach the administrators (`legal.contact`): an email address as a mailto: link, an https page as a link
// that opens in a new tab. Anything else is shown as text: the server refuses it, and a link is never made of it.

export function ContactLink({ contact, className = '' }: { contact: string; className?: string }) {
  const cls = `break-all underline underline-offset-4 outline-none touch-hit-y focus-visible:ring-2 focus-visible:ring-ring/50 ${className}`
  if (/^https:\/\//i.test(contact))
    return (
      <a href={contact} target="_blank" rel="noreferrer" className={cls} data-slot="contact-link">
        {contact}
      </a>
    )
  if (/^[^\s:/?#]+@[^\s:/?#]+$/.test(contact))
    return (
      <a href={`mailto:${contact}`} className={cls} data-slot="contact-link">
        {contact}
      </a>
    )
  return <span className="break-all">{contact}</span>
}

// The address as an href, for a menu item; '' when it is neither form.
export function contactHref(contact: string): string {
  if (/^https:\/\//i.test(contact)) return contact
  return /^[^\s:/?#]+@[^\s:/?#]+$/.test(contact) ? `mailto:${contact}` : ''
}
