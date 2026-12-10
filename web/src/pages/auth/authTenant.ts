import { useSearchParams } from 'react-router'
import { useSession } from '@/api/hooks'

// The organisation (its slug) a sign-in, registration or password page is opened for: `?tenant=` when the address names
// one, else the organisation whose own host the page is served on (docs/api.md, "An organisation's own address").
export function useAuthTenant(): string | undefined {
  const [params] = useSearchParams()
  const host = useSession().data?.host
  return params.get('tenant') ?? host?.slug
}
