import { ShieldAlert } from 'lucide-react'
import { Notice } from '@/components/layout/Notice'
import { absoluteTime } from '@/lib/time'
import { t } from '@/i18n'

// The notice of a session that holds an organization's emergency proof (docs/api.md, "Emergency accounts"): only that
// organization's administration is open, until the time it says (the hour does not slide). It leads out to the
// personal home.
export function EmergencyBanner({ org, until, onLeave }: { org: string; until: string; onLeave: () => void }) {
  return (
    <Notice
      kind="emergency"
      tone="warning"
      role="region"
      label={t.emergency.region}
      slot="emergency-banner"
      icon={<ShieldAlert />}
      text={
        <>
          {t.emergency.notice(org, absoluteTime(until))}
          <span className="sr-only"> {t.emergency.more}</span>
        </>
      }
      actions={[{ label: t.emergency.leave, onClick: onLeave }]}
    />
  )
}
