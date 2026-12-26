import { Link } from 'react-router'
import { useIpDetails } from '@/api/admin'
import { ApiError } from '@/api/client'
import { useSession } from '@/api/hooks'
import type { IpDetails } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { can } from '@/lib/access'
import { placeText } from '@/lib/ipPlace'
import { absoluteTime } from '@/lib/time'
import { tip } from '@/i18n/ipPlaces'
import { AuditField } from './AuditField'
import { useAdminPaths } from './TenantScope'

const td = tip.details
// A type the provider adds later is shown by its own name.
const kinds: Record<string, string> = tip.kinds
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

// Only what the provider said.
function Answer({ d }: { d: IpDetails }) {
  const p = d.place
  const location = [p && placeText({ country: p.country, region: p.region, city: p.city }), p?.postalCode]
    .filter(Boolean)
    .join(' · ')
  const coordinates = p?.latitude !== undefined && p.longitude !== undefined ? `${p.latitude}, ${p.longitude}` : ''
  const n = d.network
  const network = n?.name && n.asn ? `${n.name} (${n.asn})` : (n?.name ?? n?.asn)
  const fields: [string, string | undefined][] = [
    [td.location, location],
    [td.coordinates, coordinates],
    [td.timezone, p?.timezone],
    [td.network, network],
    [td.domain, n?.domain],
    [td.type, n?.type && (kinds[n.type] ?? n.type)],
    [td.hostname, d.hostname],
  ]
  return (
    <div className="grid min-w-0 gap-2 rounded-md bg-muted/50 p-3">
      <dl className="grid min-w-0 gap-2">
        {fields.map(
          ([label, value]) =>
            value && (
              <AuditField key={label} label={label} narrow>
                {value}
              </AuditField>
            ),
        )}
        {d.marks && d.marks.length > 0 && (
          <AuditField label={td.marks} narrow>
            <span className="flex flex-wrap gap-1">
              {d.marks.map((m) => (
                <Badge key={m} variant="secondary">
                  {tip.marks[m]}
                </Badge>
              ))}
            </span>
          </AuditField>
        )}
        {d.service && (
          <AuditField label={td.service} narrow>
            {d.service}
          </AuditField>
        )}
      </dl>
      <p className="text-xs text-muted-foreground" data-slot="details-from">
        {td.from(absoluteTime(d.asked))}
      </p>
    </div>
  )
}
