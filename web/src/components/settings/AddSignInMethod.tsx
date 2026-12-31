import { useEffect, useRef, useState } from 'react'
import { Fingerprint, KeyRound } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, ApiError } from '@/api/client'
import { keys, useAccount, useAuthProviders, useSession } from '@/api/hooks'
import type { AccountInfo, PublicProvider } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { ProviderIcon } from '@/components/auth/ProviderIcon'
import { signInFailure } from '@/components/auth/signInFailure'
import { ErrorState } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { ChoiceRow, ChoiceRows } from '@/components/ui/choice-row'
import { Reveal } from '@/components/ui/motion'
import { externalSignIn, nativeOf } from '@/lib/shell'
import { t } from '@/i18n'
import { ts } from '@/i18n/signin'
import { useAddPasskey } from './PasskeysSection'
import { PasswordDialog } from './SecurityPanel'
import { SettingsSection } from './SettingsParts'
import { useOutside } from './useSettings'

// The page below Security where a sign-in method is added: a row for each provider that is not linked yet, a passkey,
// and a password where there is none. `onAdded` leads back to Security, where the new one is in the list.
export function AddSignInMethod({ onAdded }: { onAdded: () => void }) {
  const session = useSession()
  const account = useAccount(session.data?.mode === 'accounts' && !!session.data.user)
  const providers = useAuthProviders()
  const failed = [account, providers].find((q) => q.isError && q.data === undefined)
  if (failed?.error)
    return (
      <ErrorState
        error={failed.error}
        message={t.fmt.labeled(t.settings.loadFailed, failed.error.message)}
        onRetry={() => void failed.refetch()}
      />
    )
  if (!session.data || !account.data || !providers.data) return <SectionSkeleton />
  return <Choices account={account.data} providers={providers.data.providers} onAdded={onAdded} />
}

function Choices({
  account,
  providers,
  onAdded,
}: {
  account: AccountInfo
  providers: PublicProvider[]
  onAdded: () => void
}) {
  const qc = useQueryClient()
  const outside = useOutside('security')
  // One linked sign-in per provider.
  const linked = new Set((account.methods ?? []).filter((m) => m.type === 'identity').map((m) => m.providerSlug))
  const linkable = providers.filter((p) => !linked.has(p.slug))

  // The person may have left the page while something was on its way: what comes of it then leads nowhere.
  const here = useRef(false)
  useEffect(() => {
    here.current = true
    return () => void (here.current = false)
  }, [])
  const added = () => {
    if (here.current) onAdded()
  }

  const passkeyRow = useRef<HTMLButtonElement>(null)
  const passkey = useAddPasskey(account, { onAdded: added, finalFocus: passkeyRow })
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [error, setError] = useState('')
  // The one the person is on the way to.
  const [linking, setLinking] = useState('')
  const link = async (p: PublicProvider) => {
    setError('')
    setLinking(p.slug)
    const fail = (message: string) => (here.current ? setError(message) : void toast.error(message))
    try {
      const start = await api.startLink(p.slug, outside.back)
      if (!('link' in start)) return outside.leave(start.url)
      const answer = await externalSignIn({ provider: start.provider, link: start.link, ...nativeOf(p) })
      if (answer.result === 'signedIn') {
        void qc.invalidateQueries({ queryKey: keys.account })
        void qc.invalidateQueries({ queryKey: keys.accountLinks })
        added()
      } else if (answer.result === 'failed') fail(signInFailure(answer.code))
    } catch (err) {
      fail(err instanceof ApiError ? err.message : t.auth.failed)
    }
    setLinking('')
  }
  const busy = linking !== '' || passkey.asking

  return (
    <SettingsSection title={ts.methods.addTitle} description={ts.methods.addHelp}>
      <ChoiceRows data-slot="methods-add">
        {linkable.map((p) => (
          <ChoiceRow
            key={`${p.kind}/${p.slug}`}
            icon={<ProviderIcon icon={p.icon} />}
            name={p.name}
            busy={linking === p.slug}
            disabled={busy}
            onClick={() => void link(p)}
          />
        ))}
        <ChoiceRow
          ref={passkeyRow}
          icon={<Fingerprint aria-hidden="true" />}
          name={ts.methods.passkey}
          note={passkey.cannot}
          busy={passkey.asking}
          disabled={busy || !!passkey.cannot}
          onClick={() => {
            setError('')
            void passkey.start()
          }}
        />
        {!account.hasPassword && (
          <ChoiceRow
            icon={<KeyRound aria-hidden="true" />}
            name={ts.methods.password}
            note={t.settings.setHelp}
            disabled={busy}
            onClick={() => setPasswordOpen(true)}
          />
        )}
      </ChoiceRows>
      <Reveal open={!!(error || passkey.error)}>
        <FormMessage>{error || passkey.error}</FormMessage>
      </Reveal>
      {passkey.dialog}
      <PasswordDialog account={account} open={passwordOpen} onOpenChange={setPasswordOpen} onDone={added} />
    </SettingsSection>
  )
}
