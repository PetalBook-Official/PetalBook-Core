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
// At the end of a line the answer that is wanted comes last, as at the foot of a sheet.
export const ACCEPT = 'touch-hit-y max-md:order-last'

export interface InvitationRow {
  key: string
  title: string
  under: string
  // What accepting tells the other side.
  note?: string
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
  // The answer last given in each row: its button shows the wait.
  const [said, setSaid] = useState<Record<string, boolean>>({})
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
            <li key={x.key} className={`${ROW} ${ROW_TWO} max-md:items-start`}>
              <span className={`${ROW_ICON} max-md:mt-1.5`}>
                <MailOpen aria-hidden="true" />
              </span>
              {/* In a narrow window the answers stand at the end of the second line, beside who asks and when: the
                  words above have the whole width. In a wide one they are beside both lines. */}
              <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2.5 py-2 md:py-1.5">
                <span className="text-sm [overflow-wrap:anywhere] max-md:col-span-2">
                  {x.title}
                  {x.note && <span className="block text-xs text-muted-foreground">{x.note}</span>}
                </span>
                <span className="col-start-1 row-start-2 text-xs [overflow-wrap:anywhere] text-muted-foreground max-md:pt-1.5">
                  {x.under}
                </span>
                <span className="flex gap-2 max-md:col-span-2 max-md:col-start-2 max-md:row-start-2 max-md:justify-end max-md:pt-1.5 md:row-span-2 md:row-start-1">
                  <Button
                    type="button"
                    size="sm"
                    className={ACCEPT}
                    busy={x.busy && said[x.key] === true && accept}
                    disabled={x.busy}
                    onClick={() => {
                      setSaid((all) => ({ ...all, [x.key]: true }))
                      x.onAnswer(true)
                    }}
                  >
                    {accept}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="touch-hit-y"
                    busy={x.busy && said[x.key] === false && decline}
                    disabled={x.busy}
                    onClick={() => {
                      setSaid((all) => ({ ...all, [x.key]: false }))
                      x.onAnswer(false)
                    }}
                  >
                    {decline}
                  </Button>
                </span>
                {actions.length > 0 && (
                  <span className="col-start-3 row-start-1 flex self-start max-md:-my-2 md:row-span-2 md:self-center">
                    <RowMenu label={tbl.invites.more(x.by.name)} actions={actions} />
                  </span>
                )}
              </div>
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
