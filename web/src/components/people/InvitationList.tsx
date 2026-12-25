// Invitations that wait for an answer, above the list of what they would add to: the spaces, and the pages shared with
// the person. The first few, then all of them.

import { useId, useState } from 'react'
import { MailOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Rows } from '@/components/ui/motion'
import { ROW, ROW_ICON, ROW_LIST, ROW_LIST_OUT, ROW_TWO } from '@/lib/listRow'
import { tbl } from '@/i18n/blocking'
import { RowMenu } from './RowMenu'
import type { usePersonActions } from './usePersonActions'

// How many are shown before "show all".
const FEW = 5

export interface InvitationRow {
  key: string
  title: string
  under: string
  // Who invites, to block or report them from the row.
  by: { id?: string; name: string }
  busy: boolean
  onAnswer: (yes: boolean) => void
}

export function InvitationList({
  heading,
  rows,
  accept,
  decline,
  slot,
  person,
}: {
  // From the page that holds the list: what its menu opens stays when the last invitation goes.
  person: ReturnType<typeof usePersonActions>
  heading: string
  rows: InvitationRow[]
  accept: string
  decline: string
  slot: string
}) {
  const [all, setAll] = useState(false)
  const id = useId()
  return (
    <section aria-labelledby={id} className="pb-6" data-slot={slot}>
      <h2 id={id} className="mb-1 text-sm font-medium">
        {heading}
      </h2>
      <Rows as="ul" className={`${ROW_LIST} ${ROW_LIST_OUT}`}>
        {(all ? rows : rows.slice(0, FEW)).map((x) => {
          const actions = person.actions(x.by)
          return (
            <li key={x.key} className={`${ROW} ${ROW_TWO} flex-wrap`}>
              <span className={ROW_ICON}>
                <MailOpen aria-hidden="true" />
              </span>
              <span className="grid min-w-0 flex-1 basis-40 py-1.5">
                <span className="text-sm [overflow-wrap:anywhere]">{x.title}</span>
                <span className="text-xs [overflow-wrap:anywhere] text-muted-foreground">{x.under}</span>
              </span>
              <span className="ml-auto flex shrink-0 items-center gap-2 py-1.5 pr-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="touch-hit-y"
                  disabled={x.busy}
                  onClick={() => x.onAnswer(false)}
                >
                  {decline}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="touch-hit-y"
                  disabled={x.busy}
                  onClick={() => x.onAnswer(true)}
                >
                  {accept}
                </Button>
                {actions.length > 0 && <RowMenu label={tbl.invites.more(x.by.name)} actions={actions} />}
              </span>
            </li>
          )
        })}
      </Rows>
      {rows.length > FEW && !all && (
        <Button type="button" variant="ghost" size="sm" className="mt-1" onClick={() => setAll(true)}>
          {tbl.invites.showAll(rows.length)}
        </Button>
      )}
    </section>
  )
}
