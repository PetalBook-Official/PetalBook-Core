import { Navigate, useLocation } from 'react-router'

// `/login/sso` was a page of its own that asked for a work address. The sign-in page's Continue finds the organization
// by the domain of the address, so the old address leads there, with what it carried.
export function SsoEntry() {
  return <Navigate to={{ pathname: '/login', search: useLocation().search }} replace />
}
