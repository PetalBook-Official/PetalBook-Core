import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { applySignIn } from '@/api/hooks'
import type { SignInAnswer } from '@/api/types'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { Button } from '@/components/ui/button'
import { ts } from '@/i18n/signin'

// The account is made and signed in, and no address of it is verified, so its username is the only way to sign in
// again. The server made it, so it is said here before the app opens.
export function AccountMade({ title, answer }: { title: string; answer: SignInAnswer }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  return (
    <AuthLayout title={title} heading={ts.accountMade.title} step="made" depth={2}>
      <p role="status" className="text-center text-sm break-words" data-slot="account-made">
        {ts.accountMade.body(answer.user.username)}
      </p>
      <Button
        type="button"
        autoFocus
        onClick={() => {
          applySignIn(qc, answer)
          navigate('/', { replace: true })
        }}
      >
        {ts.accountMade.go}
      </Button>
    </AuthLayout>
  )
}
