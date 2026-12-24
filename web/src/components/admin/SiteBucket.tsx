import { useId, useState, type FormEvent } from 'react'
import { CircleAlert, RefreshCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useCheckSiteBucket, useDeleteSiteBucket, usePutSiteBucket, useSiteBucket } from '@/api/siteBucket'
import type { SiteBucket as Bucket, SiteBucketInput } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { ErrorState, Spinner } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { SettingsSection } from '@/components/settings/SettingsParts'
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
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { formatBytes } from '@/lib/bytes'
import { absoluteTime } from '@/lib/time'
import { t } from '@/i18n'
import { tb } from '@/i18n/bucket'
import { useAcrossSite } from './TenantScope'
import { CARD_EDGE, SECTION_STACK } from '@/lib/density'

// The refusal in words: what the server says of a failed check comes with its reason.
const errorText = (e: unknown) => {
  if (e instanceof ApiError) {
    const reason = (e.body as { reason?: unknown } | undefined)?.reason
    const base = tb.errors[e.code] ?? e.message
    return e.code === 'bucket_check_failed' && typeof reason === 'string' && reason !== ''
      ? t.fmt.labeled(base, reason)
      : base
  }
  return e instanceof Error ? e.message : t.auth.failed
}

// The site's bucket for attachments (docs/api.md, "Attachments in an S3-compatible bucket"), in the site console under
// Storage: where it is, whether it works, how much the spaces keep there, and the keys, which are written and never
// shown. Site administrators only.
export function SiteBucket() {
  const site = useAcrossSite()
  return site ? <Part /> : null
}

function Part() {
  const q = useSiteBucket()
  if (q.isPending) return <SectionSkeleton />
  if (q.isError)
    return (
      <ErrorState
        error={q.error}
        message={t.fmt.labeled(tb.loadFailed, errorText(q.error))}
        onRetry={() => void q.refetch()}
      />
    )
  const bucket = q.data.bucket
  return (
    <div className={`grid w-full max-w-3xl min-w-0 grid-cols-1 ${SECTION_STACK}`} data-slot="site-bucket">
      <SettingsSection title={tb.title} description={tb.intro}>
        {bucket ? <Current bucket={bucket} /> : <p className="text-sm text-muted-foreground">{tb.none}</p>}
        <Form key={bucket ? `${bucket.endpoint}|${bucket.bucket}|${bucket.prefix}` : 'none'} bucket={bucket} />
      </SettingsSection>
    </div>
  )
}

function Current({ bucket }: { bucket: Bucket }) {
  const check = useCheckSiteBucket()
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState(false)
  const run = () => {
    setError('')
    check.mutate(undefined, { onError: (e) => setError(`${tb.checkFailed}: ${errorText(e)}`) })
  }
  const where = `${bucket.bucket}${bucket.prefix ? ` / ${bucket.prefix}` : ''}`
  return (
    <div className={`min-w-0 rounded-md border p-3 ${CARD_EDGE}`} data-slot="current-bucket" data-state={bucket.state}>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="min-w-0 font-medium break-all">{where}</span>
        <Badge variant={bucket.state === 'ok' ? 'secondary' : 'destructive'} data-state={bucket.state}>
          {tb.states[bucket.state]}
        </Badge>
        {bucket.keySet && <Badge variant="outline">{`${tb.accessKey}: ${tb.keySet}`}</Badge>}
      </div>
      <p className="mt-1 min-w-0 font-mono text-xs break-all text-muted-foreground">{bucket.endpoint}</p>
      {bucket.state === 'failing' && (
        <p className="mt-2 flex items-start gap-1.5 text-sm text-destructive" role="alert" data-slot="bucket-reason">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{bucket.reason}</span>
        </p>
      )}
      <p className="mt-1 text-xs text-muted-foreground" data-slot="bucket-counts">
        {tb.spaces(bucket.spaces)} · {tb.bytes(formatBytes(bucket.bytes))} ·{' '}
        {bucket.checkedAt ? tb.checked(absoluteTime(bucket.checkedAt)) : tb.neverChecked}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" disabled={check.isPending} onClick={run}>
          {check.isPending ? <Spinner /> : <RefreshCw aria-hidden="true" />}
          {check.isPending ? tb.checking : tb.check}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="text-destructive"
          disabled={bucket.spaces > 0}
          aria-describedby={bucket.spaces > 0 ? 'bucket-remove-why' : undefined}
          onClick={() => setRemoving(true)}
        >
          <Trash2 aria-hidden="true" />
          {tb.remove}
        </Button>
      </div>
      {bucket.spaces > 0 && (
        <p id="bucket-remove-why" className="mt-1 text-xs text-muted-foreground" data-slot="remove-blocked">
          {tb.removeBlocked(bucket.spaces)}
        </p>
      )}
      <FormNotice>{error}</FormNotice>
      {removing && <Remove onClose={() => setRemoving(false)} />}
    </div>
  )
}

function Remove({ onClose }: { onClose: () => void }) {
  const del = useDeleteSiteBucket()
  const [error, setError] = useState('')
  const go = () => {
    setError('')
    del.mutate(undefined, {
      onSuccess: () => {
        onClose()
        toast.success(tb.removed)
      },
      // The page may be older than the server: a space moved there since (409 in_use).
      onError: (e) => setError(`${tb.removeFailed}: ${errorText(e)}`),
    })
  }
  return (
    <AlertDialog open onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{tb.removeTitle}</AlertDialogTitle>
          <AlertDialogDescription>{tb.removeBody}</AlertDialogDescription>
        </AlertDialogHeader>
        <FormNotice>{error}</FormNotice>
        <AlertDialogFooter>
          <AlertDialogCancel className="min-h-11!">{tb.cancel}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            className="min-h-11!"
            disabled={del.isPending}
            onClick={(e) => {
              e.preventDefault()
              go()
            }}
          >
            {del.isPending && <Spinner />}
            {tb.removeConfirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

// Setting it, or changing it. The keys are write-only: a bucket that has keys shows that they are set, and they are sent
// only when the administrator asks to replace them (left out, the server keeps the ones in use). The server checks the
// bucket with a probe object and refuses one that fails.
function Form({ bucket }: { bucket: Bucket | null }) {
  const put = usePutSiteBucket()
  const id = useId()
  const [endpoint, setEndpoint] = useState(bucket?.endpoint ?? '')
  const [region, setRegion] = useState(bucket?.region ?? '')
  const [name, setName] = useState(bucket?.bucket ?? '')
  const [prefix, setPrefix] = useState(bucket?.prefix ?? '')
  const [pathStyle, setPathStyle] = useState(bucket?.pathStyle ?? false)
  const [replacing, setReplacing] = useState(false)
  const [accessKey, setAccessKey] = useState('')
  const [secretKey, setSecretKey] = useState('')
  const [error, setError] = useState('')
  const keysShown = !bucket?.keySet || replacing
  const keysMissing = keysShown && (accessKey.trim() === '' || secretKey === '')
  const incomplete = endpoint.trim() === '' || region.trim() === '' || name.trim() === ''
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (incomplete) return
    if (keysMissing) return setError(tb.keysRequired)
    const input: SiteBucketInput = {
      endpoint: endpoint.trim(),
      region: region.trim(),
      bucket: name.trim(),
      prefix: prefix.trim(),
      pathStyle,
      ...(keysShown ? { accessKey: accessKey.trim(), secretKey } : {}),
    }
    put.mutate(input, {
      onSuccess: () => {
        setAccessKey('')
        setSecretKey('')
        setReplacing(false)
        toast.success(tb.saved)
      },
      onError: (err) => setError(`${tb.saveFailed}: ${errorText(err)}`),
    })
  }
  const field = (
    key: string,
    label: string,
    value: string,
    set: (v: string) => void,
    extra: { help?: string; type?: string; placeholder?: string; secret?: boolean } = {},
  ) => (
    <div className="grid gap-1.5">
      <Label htmlFor={`${id}-${key}`}>{label}</Label>
      <Input
        id={`${id}-${key}`}
        name={key}
        className="min-h-11 sm:min-h-9"
        type={extra.type ?? 'text'}
        data-secret={extra.secret ? '' : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder={extra.placeholder}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
      {extra.help && <p className="text-xs text-muted-foreground">{extra.help}</p>}
    </div>
  )
  return (
    <form onSubmit={submit} className="grid min-w-0 grid-cols-1 gap-3" aria-label={tb.title} noValidate>
      {field('endpoint', tb.endpoint, endpoint, setEndpoint, {
        help: tb.endpointHelp,
        placeholder: 'https://s3.example.com',
      })}
      <div className="grid items-start min-w-0 gap-3 sm:grid-cols-2">
        {field('region', tb.region, region, setRegion, { placeholder: 'eu-1' })}
        {field('bucket', tb.bucket, name, setName, { placeholder: 'petalbook' })}
      </div>
      {field('prefix', tb.prefix, prefix, setPrefix, { help: tb.prefixHelp, placeholder: 'pb/' })}
      <div className="flex min-w-0 items-start gap-3">
        <Switch
          id={`${id}-path`}
          className="mt-0.5 min-h-6 min-w-11"
          checked={pathStyle}
          onCheckedChange={setPathStyle}
        />
        <div className="grid min-w-0 flex-1 grid-cols-1 gap-0.5 break-words">
          <Label htmlFor={`${id}-path`}>{tb.pathStyle}</Label>
          <p className="text-xs text-muted-foreground">{tb.pathStyleHelp}</p>
        </div>
      </div>
      <div className="grid min-w-0 gap-3" data-slot="bucket-keys">
        {keysShown ? (
          <>
            <div className="grid items-start min-w-0 gap-3 sm:grid-cols-2">
              {field('accessKey', tb.accessKey, accessKey, setAccessKey)}
              {field('secretKey', tb.secretKey, secretKey, setSecretKey, { type: 'password' })}
            </div>
            <p className="text-xs text-muted-foreground">{tb.keysHelp}</p>
            {bucket?.keySet && (
              <div>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setReplacing(false)
                    setAccessKey('')
                    setSecretKey('')
                  }}
                >
                  {tb.keepKeys}
                </Button>
              </div>
            )}
          </>
        ) : (
          <div className="flex min-w-0 flex-wrap items-center gap-2" data-slot="keys-set">
            <span className="text-sm">
              {tb.accessKey} · {tb.secretKey}
            </span>
            <Badge variant="secondary">{tb.keySet}</Badge>
            <Button type="button" variant="outline" onClick={() => setReplacing(true)}>
              {tb.replaceKeys}
            </Button>
          </div>
        )}
      </div>
      <FormNotice>{error}</FormNotice>
      <div>
        <Button type="submit" disabled={put.isPending || incomplete}>
          {put.isPending && <Spinner />}
          {put.isPending ? tb.saving : bucket ? tb.change : tb.save}
        </Button>
      </div>
    </form>
  )
}
