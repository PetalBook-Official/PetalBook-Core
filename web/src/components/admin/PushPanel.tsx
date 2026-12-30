import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { pushApi, pushKeys } from '@/api/push'
import type { ApnsService, PushServices, PushServicesInput, PushTestResult } from '@/api/types'
import { Field } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { AddButton, FormDialog } from '@/components/people/FormDialog'
import { SettingsRow, SettingsRows, SettingsSection } from '@/components/settings/SettingsParts'
import { SectionSkeleton } from '@/components/skeletons'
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
import { Label } from '@/components/ui/label'
import { Reveal } from '@/components/ui/motion'
import { Segmented } from '@/components/ui/segmented'
import { Textarea } from '@/components/ui/textarea'
import { shortDate } from '@/lib/time'
import { tpa } from '@/i18n/pushAdmin'

// The services that carry a notice to a closed app or browser (docs/api.md, "For the site's administrators"). A key is
// typed into a dialog, sent and forgotten: no page ever shows one again.

type Service = 'apns' | 'apns_sandbox' | 'fcm'
type Apple = Exclude<Service, 'fcm'>
const NAME: Record<Service, string> = { apns: tpa.apple, apns_sandbox: tpa.appleSandbox, fcm: tpa.google }
// The bundle id of PetalBook's own app; another build enters its own.
const TOPIC = 'app.petalbook.ios'

const said = (e: unknown) => (e instanceof ApiError ? (e.code === 'invalid' ? tpa.invalid : e.message) : tpa.testFailed)

function useSetServices() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: PushServicesInput) => pushApi.setServices(input),
    // What was sent holds a key: it is not kept once the dialog is gone.
    gcTime: 0,
    onSuccess: (now) => qc.setQueryData(pushKeys.services, now),
  })
}

export function PushPanel() {
  const q = useQuery({ queryKey: pushKeys.services, queryFn: ({ signal }) => pushApi.services(signal) })
  // Which dialog is open; it stays what it was while it closes.
  const [editing, setEditing] = useState<{ service: Service; open: boolean }>({ service: 'apns', open: false })
  const [removing, setRemoving] = useState<{ service: Service; open: boolean }>({ service: 'apns', open: false })
  if (q.isPending) return <SectionSkeleton />
  if (q.isError) return <ErrorState error={q.error} message={tpa.loadFailed} onRetry={() => void q.refetch()} />
  const services = q.data
  const row = (service: Service) => {
    const set = services[service]
    const name = NAME[service]
    return (
      <SettingsRow key={service} title={name} help={describe(services, service)}>
        <div className="flex flex-wrap justify-end gap-2">
          {set ? (
            <>
              <Button
                type="button"
                variant="outline"
                aria-label={tpa.replaceFor(name)}
                onClick={() => setEditing({ service, open: true })}
              >
                {tpa.replace}
              </Button>
              <Button
                type="button"
                variant="outline"
                aria-label={tpa.removeFor(name)}
                onClick={() => setRemoving({ service, open: true })}
              >
                {tpa.remove}
              </Button>
            </>
          ) : (
            <AddButton aria-label={tpa.addFor(name)} onClick={() => setEditing({ service, open: true })}>
              {tpa.add}
            </AddButton>
          )}
        </div>
      </SettingsRow>
    )
  }
  const close = () => setEditing((e) => ({ ...e, open: false }))
  return (
    <SettingsSection title={tpa.title}>
      <SettingsRows>
        {row('apns')}
        {row('apns_sandbox')}
        {row('fcm')}
        <SettingsRow title={tpa.browsers} help={`${tpa.madeByServer} · ${tpa.devices(services.devices.webpush)}`}>
          {null}
        </SettingsRow>
        {services.missed > 0 && (
          <SettingsRow key="missed" title={tpa.missed} help={tpa.missedCount(services.missed)}>
            {null}
          </SettingsRow>
        )}
        <Test key="test" />
      </SettingsRows>
      {editing.service === 'fcm' ? (
        <GoogleDialog open={editing.open} onClose={close} />
      ) : (
        <AppleDialog
          key={editing.service}
          open={editing.open}
          from={editing.service}
          services={services}
          onClose={close}
        />
      )}
      <RemoveDialog {...removing} onClose={() => setRemoving((r) => ({ ...r, open: false }))} />
    </SettingsSection>
  )
}

function describe(services: PushServices, service: Service): string {
  const set = services[service]
  if (!set) return tpa.notSet
  const ids =
    'keyId' in set ? [tpa.keyIdOf(set.keyId), tpa.teamIdOf(set.teamId), set.topic] : [set.projectId, set.clientEmail]
  return [...ids, tpa.setAt(shortDate(new Date(set.setAt))), tpa.devices(services.devices[service])].join(' · ')
}

function AppleDialog({
  open,
  from,
  services,
  onClose,
}: {
  open: boolean
  from: Apple
  services: PushServices
  onClose: () => void
}) {
  return open ? <AppleForm from={from} services={services} onClose={onClose} /> : null
}

// Mounted while the dialog is open: what was typed goes with it.
function AppleForm({ from, services, onClose }: { from: Apple; services: PushServices; onClose: () => void }) {
  const replacing: ApnsService | null = services[from]
  const [env, setEnv] = useState<Apple>(from)
  const [key, setKey] = useState('')
  const [keyId, setKeyId] = useState(replacing?.keyId ?? '')
  const [teamId, setTeamId] = useState(
    replacing?.teamId ?? services.apns?.teamId ?? services.apns_sandbox?.teamId ?? '',
  )
  const [topic, setTopic] = useState(replacing?.topic ?? TOPIC)
  const set = useSetServices()
  const submit = () =>
    set.mutate(
      {
        [env]: { ...(key.trim() ? { key } : {}), keyId: keyId.trim(), teamId: teamId.trim(), topic: topic.trim() },
      },
      {
        onSuccess: () => {
          toast.success(tpa.saved)
          onClose()
        },
      },
    )
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={tpa.appleTitle}
      cancel={tpa.cancel}
      submit={tpa.save}
      busy={set.isPending}
      disabled={(!key.trim() && !services[env]) || !keyId.trim() || !teamId.trim() || !topic.trim()}
      onSubmit={submit}
      error={set.error ? said(set.error) : ''}
      slot="push-apple"
    >
      <Segmented
        label={tpa.environment}
        value={env}
        onChange={(v) => setEnv(v as Apple)}
        disabled={!!replacing}
        options={[
          { value: 'apns', label: tpa.production },
          { value: 'apns_sandbox', label: tpa.sandbox },
        ]}
      />
      <Secret id="push-apple-key" label={tpa.key} value={key} onChange={setKey} keep={!!services[env]} />
      <Field label={tpa.keyId} value={keyId} onChange={(e) => setKeyId(e.target.value)} {...PLAIN} />
      <Field label={tpa.teamId} value={teamId} onChange={(e) => setTeamId(e.target.value)} {...PLAIN} />
      <Field label={tpa.topic} value={topic} onChange={(e) => setTopic(e.target.value)} {...PLAIN} />
    </FormDialog>
  )
}

const PLAIN = { autoComplete: 'off', autoCapitalize: 'off', spellCheck: false } as const

function Secret({
  id,
  label,
  value,
  onChange,
  keep = false,
}: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  // There is one already, which stays where nothing is typed.
  keep?: boolean
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={keep ? tpa.keep : undefined}
        className="max-h-40 min-h-24 font-mono break-all"
        {...PLAIN}
      />
    </div>
  )
}

function GoogleDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return open ? <GoogleForm onClose={onClose} /> : null
}
function GoogleForm({ onClose }: { onClose: () => void }) {
  const [account, setAccount] = useState('')
  const set = useSetServices()
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={tpa.googleTitle}
      cancel={tpa.cancel}
      submit={tpa.save}
      busy={set.isPending}
      disabled={!account.trim()}
      onSubmit={() =>
        set.mutate(
          { fcm: { account } },
          {
            onSuccess: () => {
              toast.success(tpa.saved)
              onClose()
            },
          },
        )
      }
      error={set.error ? said(set.error) : ''}
      slot="push-google"
    >
      <Secret id="push-google-account" label={tpa.account} value={account} onChange={setAccount} />
    </FormDialog>
  )
}

function RemoveDialog({ service, open, onClose }: { service: Service; open: boolean; onClose: () => void }) {
  const set = useSetServices()
  const name = NAME[service]
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{tpa.removeTitle(name)}</AlertDialogTitle>
          <AlertDialogDescription>{tpa.removeHelp}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tpa.cancel}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            busy={set.isPending && tpa.remove}
            onClick={() =>
              set.mutate(
                { [service]: null },
                {
                  onSuccess: () => {
                    toast.success(tpa.removed)
                    onClose()
                  },
                  onError: (e) => toast.error(said(e)),
                },
              )
            }
          >
            {tpa.remove}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

const answer = (r: PushTestResult) =>
  r.ok ? tpa.sent : r.status === 0 ? tpa.unreached : tpa.refused(r.reason, r.status)

// A notice to the administrator's own devices, and what each service said of it.
function Test() {
  const test = useMutation({ mutationFn: pushApi.test })
  const results = test.data?.results
  return (
    <div>
      <SettingsRow inline title={tpa.test} help={tpa.testHelp}>
        <Button type="button" busy={test.isPending && tpa.sendTest} onClick={() => test.mutate()}>
          {tpa.sendTest}
        </Button>
      </SettingsRow>
      {/* The answer stands under the row's small text; the pull is on the whole of it, which cuts at its own edge. */}
      <Reveal open={!!results || test.isError} className="-mt-2">
        <div role="status" className="pb-3 text-xs text-muted-foreground" data-slot="push-test">
          {test.isError && <p className="text-destructive">{said(test.error)}</p>}
          {results?.length === 0 && <p>{tpa.noDevices}</p>}
          <ul className="flex flex-col gap-2">
            {results?.map((r, i) => (
              <li key={i} className="min-w-0 break-words">
                <span className="block">{r.device}</span>
                <span className={`block ${r.ok ? '' : 'text-destructive'}`}>{answer(r)}</span>
              </li>
            ))}
          </ul>
        </div>
      </Reveal>
    </div>
  )
}
