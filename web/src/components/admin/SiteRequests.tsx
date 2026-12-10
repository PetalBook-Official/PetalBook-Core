import { HOME_TENANT } from '@/lib/currentTenant'
import { JoinRequests } from './JoinRequests'

// The requests to join the site itself (the personal home), decided by the site's administrators: the same list as an
// organisation's, for the home's id. The console offers the page only while the site's registration.approval is on.
export function SiteRequests() {
  return (
    <div className="max-w-3xl">
      <JoinRequests tenant={HOME_TENANT} asking />
    </div>
  )
}
