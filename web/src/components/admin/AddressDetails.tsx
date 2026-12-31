import { Link } from 'react-router'
import { useIpDetails } from '@/api/admin'
import { ApiError } from '@/api/client'
import { useSession } from '@/api/hooks'
import { FormNotice } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { can } from '@/lib/access'
import { tip } from '@/i18n/ipPlaces'
import { Answer } from './ipPlaces/Answer'
import { useAdminPaths } from './TenantScope'

const td = tip.details
// What the settings can mend.
const IN_SETTINGS = ['ip_details_off', 'ip_details_token']

// "View details" of the address of one row (docs/api.md, "Places of addresses"): asked by the button and never else. Keyed
// by the row's id, so another row starts without an answer and an answer for a row left is dropped.
export function AddressDetails({ id }: { id: string }) {
  const ask = useIpDetails()
  const me = useSession().data?.user
  const { path } = useAdminPaths()
  const answer = ask.data
  const error = ask.error
  const mend = error instanceof ApiError && IN_SETTINGS.includes(error.code) && can(me, 'site.settings.manage')
  return (
    <div className="grid min-w-0 gap-2 pt-2" data-slot="address-details">
      {/* The button's room stays when the answer is there, so nothing under it jumps. */}
      <div className="flex min-h-9 items-center">
        {answer ? (
          <span className="pb-fade text-xs font-medium">{td.heading}</span>
        ) : (
          <Button
            type="button"
            variant="outline"
            className="touch-hit-y"
            busy={ask.isPending && td.view}
            onClick={() => ask.mutate(id)}
          >
            {td.view}
          </Button>
        )}
      </div>
      <FormNotice>{error?.message}</FormNotice>
      <Reveal open={mend}>
        {mend && (
          <Link
            to={path('audit', 'places')}
            className="touch-hit-y inline-flex min-h-8 items-center justify-self-start rounded-sm text-sm underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            {td.settings}
          </Link>
        )}
      </Reveal>
      <Reveal open={!!answer}>{answer && <Answer d={answer} />}</Reveal>
    </div>
  )
}
