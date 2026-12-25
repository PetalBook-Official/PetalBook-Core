import { useState } from 'react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useSession } from '@/api/hooks'
import { useCreateOrganization, useJoinable, useRequestJoin, useWithdrawJoin } from '@/api/organizations'
import type { JoinableOrg, UserTenant } from '@/api/types'
import { Field, FormMessage } from '@/components/auth/Field'
import { ErrorState, Spinner } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { TakeOutDialog } from '@/components/organizations/TakeOutDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { AddButton, FormDialog } from '@/components/people/FormDialog'
import { absoluteTime } from '@/lib/time'
import { t } from '@/i18n'
import { torg } from '@/i18n/orgs'
import { SettingsRow, SettingsRows, SettingsSection } from './SettingsParts'
import { SECTION_STACK_Y } from '@/lib/density'
import { Reveal } from '@/components/ui/motion'
import { refusalOf } from '@/components/moderation/refusal'

// The organizations of the account (docs/api.md, "Joining, leaving, and creating organizations"): those the person is in,
// with leaving; those their verified addresses let them join; and making one of their own. All of it is about the
// person's places: the account itself is never changed here.
export function OrganizationsPanel() {
  const session = useSession()
  const joinable = useJoinable()
  const [leaving, setLeaving] = useState<UserTenant | null>(null)
  if (session.isPending || joinable.isPending) return <SectionSkeleton />
  if (session.isError || joinable.isError)
    return (
      <ErrorState
        error={session.error ?? joinable.error}
        message={t.fmt.labeled(t.settings.loadFailed, (session.error ?? joinable.error)?.message ?? '')}
        onRetry={() => {
          void session.refetch()
          void joinable.refetch()
        }}
      />
    )
  const mine = session.data?.user?.tenants ?? []
  return (
    <div className={SECTION_STACK_Y} data-slot="organizations">
      <p className="text-sm text-muted-foreground">{torg.intro}</p>
      <SettingsSection
        title={torg.mine}
        id="my-organizations-heading"
        actions={joinable.data.canCreate && <CreateOrganization />}
      >
        {mine.length === 0 && <p className="pb-fade text-sm text-muted-foreground">{torg.none}</p>}
        <SettingsRows>
          {mine.map((o) => (
            <SettingsRow inline key={o.id} title={o.name} help={t.roles[o.role]}>
              <div className="flex flex-wrap items-center gap-2">
                {o.state === 'suspended' && <Badge variant="outline">{torg.suspended}</Badge>}
                <Button type="button" variant="outline" onClick={() => setLeaving(o)}>
                  {torg.leave}
                </Button>
              </div>
            </SettingsRow>
          ))}
        </SettingsRows>
      </SettingsSection>
      <SettingsSection title={torg.joinHeading} id="join-organizations-heading" description={torg.joinHelp}>
        {joinable.data.organizations.length === 0 && (
          <p className="pb-fade text-sm text-muted-foreground">{torg.joinNone}</p>
        )}
        <SettingsRows>
          {joinable.data.organizations.map((o) => (
            <JoinRow key={o.tenant.id} org={o} />
          ))}
        </SettingsRows>
      </SettingsSection>
      {leaving && (
        <TakeOutDialog
          tenant={leaving.id}
          tenantName={leaving.name}
          user={null}
          name={session.data?.user?.name ?? ''}
          onClose={() => setLeaving(null)}
        />
      )}
    </div>
  )
}

function JoinRow({ org }: { org: JoinableOrg }) {
  const ask = useRequestJoin()
  const withdraw = useWithdrawJoin()
  const [error, setError] = useState('')
  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : torg.joinFailed)
  const pending = org.request?.state === 'pending' ? org.request : null
  return (
    <SettingsRow
      inline
      title={org.tenant.name}
      help={pending ? torg.asked(absoluteTime(pending.expires)) : torg.via[org.join]}
    >
      <div className="flex flex-col gap-1">
        {org.join === 'sso' ? null : pending ? (
          <Button
            type="button"
            variant="outline"
            disabled={withdraw.isPending}
            onClick={() => {
              setError('')
              withdraw.mutate(pending.id, { onSuccess: () => toast.success(torg.withdrawn), onError: fail })
            }}
          >
            {withdraw.isPending && <Spinner />}
            {torg.withdraw}
          </Button>
        ) : (
          <Button
            type="button"
            disabled={ask.isPending}
            onClick={() => {
              setError('')
              ask.mutate(org.tenant.id, {
                onSuccess: (a) =>
                  toast.success('joined' in a ? torg.joined(org.tenant.name) : torg.requested(org.tenant.name)),
                onError: fail,
              })
            }}
          >
            {ask.isPending && <Spinner />}
            {org.join === 'auto' ? torg.joinNow : torg.ask}
          </Button>
        )}
        <Reveal open={!!error}>
          <FormMessage>{error}</FormMessage>
        </Reveal>
      </div>
    </SettingsRow>
  )
}

const slugOf = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)

function CreateOrganization() {
  const create = useCreateOrganization()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugTouched, setSlugTouched] = useState(false)
  const [error, setError] = useState('')
  // The filter refused one of the two: said at its field.
  const [refused, setRefused] = useState<{ name?: string; slug?: string }>({})
  const submit = () => {
    setError('')
    setRefused({})
    create.mutate(
      { name: name.trim(), slug },
      {
        onSuccess: (r) => {
          toast.success(torg.created(r.tenant.name))
          setOpen(false)
          setName('')
          setSlug('')
          setSlugTouched(false)
        },
        onError: (err) => {
          const why = refusalOf(err)
          if (why) return setRefused({ [why.field === 'organizationSlug' ? 'slug' : 'name']: why.message })
          setError(err instanceof ApiError ? err.message : torg.createFailed)
        },
      },
    )
  }
  return (
    <>
      <AddButton
        data-add="organization"
        onClick={() => {
          setError('')
          setRefused({})
          setOpen(true)
        }}
      >
        {torg.create}
      </AddButton>
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title={torg.createHeading}
        description={torg.createHelp}
        cancel={torg.cancel}
        submit={torg.create}
        busy={create.isPending}
        disabled={!name.trim() || slug.length < 2}
        onSubmit={submit}
        error={error}
        slot="organization-create"
      >
        <Field
          label={torg.name}
          value={name}
          error={refused.name}
          maxLength={80}
          onChange={(e) => {
            setRefused({})
            setName(e.target.value)
            if (!slugTouched) setSlug(slugOf(e.target.value))
          }}
          autoComplete="off"
          required
        />
        <Field
          label={torg.slug}
          help={torg.slugHelp}
          value={slug}
          error={refused.slug}
          maxLength={32}
          onChange={(e) => {
            setRefused({})
            setSlugTouched(true)
            setSlug(e.target.value.toLowerCase())
          }}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          required
        />
      </FormDialog>
    </>
  )
}
