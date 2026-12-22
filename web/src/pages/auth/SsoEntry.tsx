import { Navigate, useLocation } from 'react-router'

// `/login/sso` was a page of its own that asked for a work address. The sign-in page's Continue finds the organization
// by the domain of the address, so the old address leads there, with what it carried. `local=1`: the address is asked
// for in every mode, also where the page folds its form or goes to the site's own provider by itself.
export function SsoEntry() {
  const q = new URLSearchParams(useLocation().search)
  q.set('local', '1')
  return <Navigate to={{ pathname: '/login', search: q.toString() }} replace />
}
