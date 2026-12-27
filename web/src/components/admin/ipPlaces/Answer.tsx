import type { IpDetails } from '@/api/types'
import { Badge } from '@/components/ui/badge'
import { detailsCredit, placeText } from '@/lib/ipPlace'
import { usePublicOrigin } from '@/lib/publicAddress'
import { absoluteTime } from '@/lib/time'
import { t } from '@/i18n'
import { tip } from '@/i18n/ipPlaces'
import { AttributionLine } from '../AddressPlace'
import { AuditField } from '../AuditField'

const td = tip.details
// A type the provider adds later is shown by its own name.
const kinds: Record<string, string> = tip.kinds

// What the online source said of one IP, as the drawer of the log and the test of the settings show it: only what came.
export function Answer({ d }: { d: IpDetails }) {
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
  const marks = d.marks ?? []
  const known = fields.some(([, value]) => value) || marks.length > 0 || !!d.service
  return (
    <div className="grid min-w-0 gap-2 rounded-md bg-muted/50 p-3" data-slot="ip-answer">
      {known ? (
        <dl className="grid min-w-0 gap-2">
          {fields.map(
            ([label, value]) =>
              value && (
                <AuditField key={label} label={label} narrow>
                  {value}
                </AuditField>
              ),
          )}
          {marks.length > 0 && (
            <AuditField label={td.marks} narrow>
              <span className="flex flex-wrap gap-1">
                {marks.map((m) => (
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
      ) : (
        <p className="text-sm break-words">{td.nothing}</p>
      )}
      <p className="text-xs break-words text-muted-foreground" data-slot="details-from">
        {td.from(d.source, absoluteTime(d.asked))}
      </p>
      <Credit d={d} />
    </div>
  )
}

// The line the source asks for, under what it said.
function Credit({ d }: { d: IpDetails }) {
  const origin = usePublicOrigin()
  const site = origin ? new URL(origin).host : t.appName
  return <AttributionLine line={detailsCredit(d.provider, d.credit, site)} slot="details-credit" />
}
