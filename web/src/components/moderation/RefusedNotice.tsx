// Why text cannot be made public: the sentence, the lines of the text the words are in, and where to write if the
// filter is wrong. Everything shown is plain text.

import { useState } from 'react'
import { Link } from 'react-router'
import type { ContentRefused, RefusedPlace } from '@/api/types'
import { ContactLink } from '@/components/moderation/ContactLink'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { buttonVariants } from '@/components/ui/button'
import { useContact } from '@/lib/features'
import { tfl } from '@/i18n/filter'

const words = tfl.refused

const fieldName = (field: string) =>
  field.startsWith('field:') ? field.slice('field:'.length) : (words.fields[field as 'body'] ?? words.fields.body)

export function RefusedNotice({ refused }: { refused: ContentRefused }) {
  const contact = useContact()
  const list = refused.words.join(words.join)
  return (
    <div
      role="alert"
      data-slot="refused-notice"
      className="grid min-w-0 gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm"
    >
      <p className="break-words text-destructive">
        {contact ? (
          <>
            {words.contactLead(list)}
            {/* The address goes to the next line whole where it can. */}
            <span className="inline-block max-w-full">
              <ContactLink contact={contact} />
            </span>
            {words.contactTail}
          </>
        ) : (
          words.sentence(list)
        )}
      </p>
      {refused.places && refused.places.length > 0 && (
        <ul className="grid min-w-0 gap-1">
          {refused.places.map((p, i) => (
            <Place key={i} place={p} />
          ))}
        </ul>
      )}
    </div>
  )
}

function Place({ place: p }: { place: RefusedPlace }) {
  return (
    <li className="min-w-0 break-words">
      <span className="text-muted-foreground">{words.place(fieldName(p.field))}</span>
      {p.text.slice(0, p.start)}
      <mark className="rounded-sm bg-destructive/20 px-0.5 text-foreground">
        <span className="sr-only">{words.marked}</span>
        {p.text.slice(p.start, p.end)}
      </mark>
      {p.text.slice(p.end)}
    </li>
  )
}

// The same where there is no room for it: a menu item was refused. It stands until it is closed; `refused` stays while
// it leaves. `to`: the page, where the text is changed.
export function RefusedDialog({
  refused,
  to,
  onClose,
}: {
  refused: ContentRefused | null
  to: string
  onClose: () => void
}) {
  const [last, setLast] = useState(refused)
  if (refused && refused !== last) setLast(refused)
  return (
    <ResponsiveDialog
      open={refused !== null}
      onOpenChange={(open) => !open && onClose()}
      title={words.title}
      footer={
        <Link to={to} className={buttonVariants()}>
          {words.open}
        </Link>
      }
    >
      <div className="py-1">{last && <RefusedNotice refused={last} />}</div>
    </ResponsiveDialog>
  )
}
