import { SECTION_STACK } from '@/lib/density'
import { OrgGitHub } from './OrgGitHub'
import { OrgStorageTarget } from './OrgStorageTarget'

// An organization's connections, as the site's are on one page: the GitHub accounts it is connected to, then where its
// spaces' repositories are made through them.
export function OrgStorageConnections() {
  return (
    <div className={`grid min-w-0 grid-cols-1 ${SECTION_STACK}`}>
      <OrgGitHub />
      <OrgStorageTarget />
    </div>
  )
}
