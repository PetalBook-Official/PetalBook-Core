import { useId, useState } from 'react'
import { KeyRound, Trash2 } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { usePutSetting, useScim, useScimChange } from '@/api/admin'
import { ApiError } from '@/api/client'
import { keys, useSession } from '@/api/hooks'
import type { CreatedScimToken, ScimToken } from '@/api/types'
import { Field, FormNotice } from '@/components/auth/Field'
import { AddButton, FormDialog } from '@/components/people/FormDialog'
import { ErrorState } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { SettingsRow, SettingsRows, SettingsSection } from '@/components/settings/SettingsParts'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Reveal, Rows } from '@/components/ui/motion'
import { ownTenantOf } from '@/lib/access'
import { relativeTime } from '@/lib/time'
import { tscim } from '@/i18n/scim'
import { tsg } from '@/i18n/setup'
import { Guide, GuideSwitch, UseGuideButton, type GuideStepDef } from '@/components/guide/Guide'
import { RecordField } from './DomainsSection'
import { useScope } from './TenantScope'
import { CARD_EDGE } from '@/lib/density'
import { usePrivate } from '@/lib/privateEntry'

const ts = tscim

// The client already put the refusal in the page's words (apiErrors).
const explain = (e: unknown, fallback: string): string => (e instanceof ApiError ? e.message || fallback : fallback)

// The organization's SCIM provisioning, in its console (Settings, Provisioning): the tenant whose scope the console is
// in, or the administrator's own.
export function OrgScim() {
  const scope = useScope()
  const own = ownTenantOf(useSession().data?.user)?.id ?? ''
  return (
    <div className="max-w-3xl">
      <ScimSection tenant={scope ?? own} />
    </div>
  )
}

// The switch, the address to give the identity provider, when it last called, and the tokens it calls with. A new
// token's secret is shown only by the answer that makes it, so it is kept here, in the page, until it is dismissed.
export function ScimSection({ tenant }: { tenant: string }) {
  const q = useScim(tenant)
  const [fresh, setFresh] = useState<CreatedScimToken | null>(null)
  // (The guide has it once more, to paste.)
  usePrivate(fresh !== null)
  if (q.isPending) return <SectionSkeleton />
  if (q.isError) return <ErrorState error={q.error} message={ts.loadFailed} onRetry={() => void q.refetch()} />
  const { enabled, endpoint, tokens, max, lastSync } = q.data
  const plain = (
    <SettingsSection title={ts.title} description={ts.help} id={`scim-${tenant}`}>
      <UseGuideButton />
      <div className="grid min-w-0 gap-4" data-slot="scim">
        <EnableRow tenant={tenant} enabled={enabled} />
        <div className={`grid min-w-0 gap-2 rounded-lg border p-4 ${CARD_EDGE}`} data-slot="scim-endpoint">
          <h4 className="text-sm font-medium">{ts.endpoint.title}</h4>
          <RecordField label={ts.endpoint.label} text={endpoint} />
          <p className="text-xs text-muted-foreground">{ts.endpoint.help}</p>
          <p className="text-xs" data-slot="scim-sync" data-synced={lastSync ? 'yes' : 'no'}>
            {lastSync ? ts.sync.last(relativeTime(lastSync)) : ts.sync.never}
          </p>
        </div>
        <div className="grid min-w-0 gap-3">
          <div className="grid gap-0.5">
            <div className="flex min-w-0 items-center justify-between gap-2">
              <h4 className="min-w-0 text-sm font-medium">{ts.tokens.title}</h4>
              <MakeToken tenant={tenant} full={tokens.length >= max} onMade={setFresh} />
            </div>
            <p className="text-xs text-muted-foreground">{ts.tokens.help}</p>
            {tokens.length >= max && <Full max={max} />}
          </div>
          <Reveal open={!!fresh}>{fresh && <FreshToken created={fresh} onDone={() => setFresh(null)} />}</Reveal>
          {tokens.length === 0 && (
            <p className="pb-fade text-sm text-muted-foreground" data-slot="scim-empty">
              {ts.tokens.empty}
            </p>
          )}
          <Rows className="grid min-w-0 gap-3 empty:hidden" data-slot="scim-tokens">
            {tokens.map((t) => (
              <TokenCard
                key={t.id}
                tenant={tenant}
                t={t}
                onRevoked={() => setFresh((f) => (f?.id === t.id ? null : f))}
              />
            ))}
          </Rows>
        </div>
      </div>
    </SettingsSection>
  )
  const g = tsg.scim
  const steps: GuideStepDef[] = [
    {
      id: 'enable',
      title: g.enable.title,
      outside: false,
      body: <p>{g.enable.body}</p>,
      children: <EnableRow tenant={tenant} enabled={enabled} />,
      ready: enabled,
      hint: g.enable.needed,
    },
    {
      id: 'token',
      title: g.token.title,
      outside: false,
      body: <p>{g.token.body}</p>,
      children: (
        <>
          <Reveal open={fresh !== null}>{fresh && <FreshToken created={fresh} onDone={() => setFresh(null)} />}</Reveal>
          <MakeToken tenant={tenant} full={tokens.length >= max} onMade={setFresh} className="justify-self-start" />
          {tokens.length >= max && <Full max={max} />}
        </>
      ),
      ready: tokens.length > 0,
      hint: g.token.needed,
    },
    {
      id: 'paste',
      title: g.paste.title,
      outside: true,
      body: <p>{g.paste.body}</p>,
      copy: [
        { label: g.paste.base, value: endpoint },
        ...(fresh ? [{ label: g.paste.token, value: fresh.token }] : []),
      ],
      ...(fresh ? {} : { children: <p className="text-xs text-muted-foreground">{g.paste.gone}</p> }),
    },
    {
      id: 'test',
      title: g.test.title,
      outside: true,
      body: <p>{g.test.body}</p>,
      test: {
        run: async () => {
          const r = await q.refetch()
          return r.data?.lastSync ? { ok: true } : { ok: false, message: g.test.notYet }
        },
      },
    },
  ]
  return (
    <GuideSwitch
      inline
      initial={enabled || tokens.length > 0 ? 'form' : 'guide'}
      guide={
        <SettingsSection title={g.title} description={g.intro} id={`scim-${tenant}`}>
          <Guide title={g.title} intro={g.intro} steps={steps} />
        </SettingsSection>
      }
      form={plain}
    />
  )
}

// Turning it on is the organization's own setting (features.scim), which the site may lock.
function EnableRow({ tenant, enabled }: { tenant: string; enabled: boolean }) {
  const put = usePutSetting()
  const qc = useQueryClient()
  const id = useId()
  const [error, setError] = useState('')
  const change = (on: boolean) => {
    setError('')
    put.mutate(
      { tenant, key: 'features.scim', value: on },
      {
        onSuccess: () => {
          // What the page reads is the answer of its own route, which the setting's change does not move.
          void qc.invalidateQueries({ queryKey: keys.scim(tenant) })
          toast.success(on ? ts.enable.on : ts.enable.off)
        },
        onError: (e) => setError(explain(e, ts.enable.failed)),
      },
    )
  }
  return (
    <div className="grid min-w-0 gap-1" data-slot="scim-enable" data-edits="features.scim">
      <SettingsRows>
        <SettingsRow inline title={ts.enable.label} help={ts.enable.help} controlId={id}>
          <Switch id={id} checked={enabled} disabled={put.isPending} onCheckedChange={change} />
        </SettingsRow>
      </SettingsRows>
      <FormNotice>{error}</FormNotice>
    </div>
  )
}

function MakeToken({
  tenant,
  full,
  onMade,
  className,
}: {
  tenant: string
  full: boolean
  onMade: (t: CreatedScimToken) => void
  className?: string
}) {
  const change = useScimChange(tenant)
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const submit = () => {
    setError('')
    change.mutate(
      { op: 'make', name: name.trim() },
      {
        onSuccess: (t) => {
          setName('')
          setOpen(false)
          if (t) {
            onMade(t)
            toast.success(ts.make.made(t.name))
          }
        },
        onError: (err) => setError(explain(err, ts.make.failed)),
      },
    )
  }
  return (
    <>
      <AddButton
        data-add="scim"
        className={className}
        disabled={full}
        onClick={() => {
          setError('')
          setOpen(true)
        }}
      >
        {ts.make.submit}
      </AddButton>
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title={ts.make.submit}
        description={ts.make.help}
        cancel={ts.tokens.cancel}
        submit={change.isPending ? ts.make.making : ts.make.submit}
        busy={change.isPending}
        disabled={name.trim() === ''}
        onSubmit={submit}
        error={error}
        slot="scim-make"
      >
        <Field
          label={ts.make.label}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={ts.make.placeholder}
          autoComplete="off"
          maxLength={80}
          aria-invalid={error ? true : undefined}
        />
      </FormDialog>
    </>
  )
}

// Why no more can be made.
function Full({ max }: { max: number }) {
  return (
    <p className="pb-fade text-xs text-muted-foreground" data-slot="scim-full">
      {ts.tokens.full(max)}
    </p>
  )
}

// The secret of the token just made: shown once, with its copy button.
function FreshToken({ created, onDone }: { created: CreatedScimToken; onDone: () => void }) {
  return (
    <div
      className={`grid min-w-0 gap-2 rounded-lg border border-brand/40 bg-brand/5 p-3 ${CARD_EDGE}`}
      role="group"
      aria-label={ts.fresh.title(created.name)}
      data-slot="scim-fresh"
    >
      <h5 className="text-sm font-medium break-words">{ts.fresh.title(created.name)}</h5>
      <p className="text-xs text-muted-foreground">{ts.fresh.help}</p>
      <RecordField label={ts.fresh.label} text={created.token} />
      <div>
        <Button type="button" variant="ghost" onClick={onDone}>
          {ts.fresh.done}
        </Button>
      </div>
    </div>
  )
}

function TokenCard({ tenant, t, onRevoked }: { tenant: string; t: ScimToken; onRevoked: () => void }) {
  const change = useScimChange(tenant)
  const [revoking, setRevoking] = useState(false)
  const revoke = () =>
    change.mutate(
      { op: 'revoke', id: t.id },
      {
        onSuccess: () => {
          onRevoked()
          toast.success(ts.tokens.revoked(t.name))
        },
        onError: (e) => toast.error(explain(e, ts.failed)),
      },
    )
  return (
    <li className={`grid min-w-0 gap-2 rounded-lg border p-4 ${CARD_EDGE}`} data-slot="scim-token" data-token={t.id}>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <KeyRound className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 text-sm font-medium break-words">{t.name}</span>
        <code className="font-mono text-xs break-all text-muted-foreground" data-slot="scim-prefix">
          {t.prefix}…
        </code>
      </div>
      <p className="text-xs text-muted-foreground">
        {ts.tokens.created(relativeTime(t.created))}
        {t.createdBy ? `, ${ts.tokens.by(t.createdBy)}` : ''}
      </p>
      <p className="text-xs text-muted-foreground" data-slot="scim-used" data-used={t.lastUsed ? 'yes' : 'no'}>
        {t.lastUsed ? ts.tokens.used(relativeTime(t.lastUsed)) : ts.tokens.unused}
      </p>
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"

          disabled={change.isPending}
          aria-label={ts.tokens.revokeLabel(t.name)}
          onClick={() => setRevoking(true)}
        >
          <Trash2 aria-hidden="true" />
          {ts.tokens.revoke}
        </Button>
      </div>
      <AlertDialog open={revoking} onOpenChange={setRevoking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">{ts.tokens.revokeTitle(t.name)}</AlertDialogTitle>
            <AlertDialogDescription>{ts.tokens.revokeBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{ts.tokens.cancel}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={revoke}>
              {ts.tokens.revoke}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  )
}
