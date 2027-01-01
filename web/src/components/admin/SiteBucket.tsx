import { useId, useState, type ComponentProps, type FormEvent } from 'react'
import { CircleAlert, Pencil, RefreshCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useCheckSiteBucket, useDeleteSiteBucket, usePutSiteBucket, useSiteBucket } from '@/api/siteBucket'
import type { SiteBucket as Bucket, SiteBucketInput } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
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
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { RequiredMark } from '@/components/ui/field-mark'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Reveal } from '@/components/ui/motion'
import { useQuestion } from '@/components/ui/question'
import { SwitchField } from '@/components/ui/switch-field'
import { formatBytes } from '@/lib/bytes'
import { absoluteTime } from '@/lib/time'
import { t } from '@/i18n'
import { tb } from '@/i18n/bucket'
import { tt } from '@/i18n/tenants'
import { SettingLine } from './SettingsPanel'
import { useAcrossSite } from './TenantScope'
import { SECTION_STACK } from '@/lib/density'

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
  const [editing, setEditing] = useState(false)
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
      <SettingsSection title={tb.title} help={tb.intro}>
        {bucket ? (
          <Current bucket={bucket} onEdit={() => setEditing(true)} />
        ) : (
          <div className="grid justify-items-start gap-3" data-slot="no-bucket">
            <div>
              <p className="text-sm font-medium">{tb.notSet}</p>
              <p className="text-sm text-muted-foreground">{tb.none}</p>
            </div>
            <Button type="button" onClick={() => setEditing(true)}>
              {tb.setUp}
            </Button>
          </div>
        )}
      </SettingsSection>
      {editing && <BucketDialog bucket={bucket} onClose={() => setEditing(false)} />}
    </div>
  )
}

// A fact of the bucket: a line with nothing to open.
function Fact({
  id,
  ...line
}: { id: string } & Pick<ComponentProps<typeof SettingLine>, 'name' | 'value' | 'valueIcon' | 'foot'>) {
  return (
    <SettingLine
      {...line}
      rowId={`bucket:${id}`}
      settingKey={`bucket:${id}`}
      changed={false}
      undoDisabled
      onUndo={() => {}}
      message={null}
    />
  )
}

function Current({ bucket, onEdit }: { bucket: Bucket; onEdit: () => void }) {
  const check = useCheckSiteBucket()
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState(false)
  const run = () => {
    setError('')
    check.mutate(undefined, { onError: (e) => setError(`${tb.checkFailed}: ${errorText(e)}`) })
  }
  const failing = bucket.state === 'failing'
  const key = bucket.keySet
  return (
    <div className="grid min-w-0 gap-3" data-slot="current-bucket" data-state={bucket.state}>
      <ul className="-mx-3">
        <Fact
          id="check"
          name={tb.lastCheck}
          value={`${tb.states[bucket.state]} · ${bucket.checkedAt ? absoluteTime(bucket.checkedAt) : tb.neverChecked}`}
          valueIcon={failing && <CircleAlert aria-hidden="true" className="size-4 shrink-0 text-destructive" />}
          foot={
            <Reveal open={failing}>
              {failing && (
                <p
                  className="px-3 pb-2 text-sm [overflow-wrap:anywhere] text-destructive"
                  role="alert"
                  data-slot="bucket-reason"
                >
                  {bucket.reason}
                </p>
              )}
            </Reveal>
          }
        />
        <Fact id="endpoint" name={tb.endpoint} value={bucket.endpoint} />
        <Fact id="region" name={tb.region} value={bucket.region} />
        <Fact id="bucket" name={tb.bucket} value={bucket.bucket} />
        <Fact id="prefix" name={tb.prefix} value={bucket.prefix || tb.noPrefix} />
        <Fact id="pathStyle" name={tb.pathStyle} value={bucket.pathStyle ? tt.settings.on : tt.settings.off} />
        <Fact id="accessKey" name={tb.accessKey} value={key ? tb.keySet : tb.keyUnset} />
        <Fact id="secretKey" name={tb.secretKey} value={key ? tb.saved : tb.keyUnset} />
        <Fact
          id="usage"
          name={tb.usage}
          value={`${tb.spaces(bucket.spaces)} · ${tb.bytes(formatBytes(bucket.bytes))}`}
        />
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={onEdit}>
          <Pencil aria-hidden="true" />
          {tb.edit}
        </Button>
        <Button type="button" variant="outline" busy={check.isPending && tb.check} onClick={run}>
          <RefreshCw aria-hidden="true" />
          {tb.check}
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
        <p id="bucket-remove-why" className="text-xs text-muted-foreground" data-slot="remove-blocked">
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
            busy={del.isPending && tb.removeConfirm}
            onClick={(e) => {
              e.preventDefault()
              go()
            }}
          >
            {tb.removeConfirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

// Setting it, or changing it, in a dialog. The keys are write-only: a bucket that has keys shows that they are set, and
// they are sent only when the administrator asks to replace them (left out, the server keeps the ones in use). The server
// checks the bucket with a probe object and refuses one that fails. Closing it with something typed asks first.
function BucketDialog({ bucket, onClose }: { bucket: Bucket | null; onClose: () => void }) {
  const put = usePutSiteBucket()
  const id = useId()
  const formId = `${id}-form`
  // What the dialog opened with: a read of the bucket meanwhile does not move what counts as typed.
  const [from] = useState(bucket)
  const [endpoint, setEndpoint] = useState(from?.endpoint ?? '')
  const [region, setRegion] = useState(from?.region ?? '')
  const [name, setName] = useState(from?.bucket ?? '')
  const [prefix, setPrefix] = useState(from?.prefix ?? '')
  const [pathStyle, setPathStyle] = useState(from?.pathStyle ?? false)
  const [replacing, setReplacing] = useState(false)
  const [accessKey, setAccessKey] = useState('')
  const [secretKey, setSecretKey] = useState('')
  const [error, setError] = useState('')
  const keysShown = !from?.keySet || replacing
  const keysMissing = keysShown && (accessKey.trim() === '' || secretKey === '')
  const incomplete = endpoint.trim() === '' || region.trim() === '' || name.trim() === ''
  const dirty =
    endpoint !== (from?.endpoint ?? '') ||
    region !== (from?.region ?? '') ||
    name !== (from?.bucket ?? '') ||
    prefix !== (from?.prefix ?? '') ||
    pathStyle !== (from?.pathStyle ?? false) ||
    accessKey !== '' ||
    secretKey !== ''
  const { ask, question } = useQuestion(dirty)
  const close = async () => {
    if (put.isPending) return
    if (dirty && !(await ask(tb.discard))) return
    onClose()
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (incomplete || put.isPending) return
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
        toast.success(tb.saved)
        onClose()
      },
      onError: (err) => setError(`${tb.saveFailed}: ${errorText(err)}`),
    })
  }
  const field = (
    key: string,
    label: string,
    value: string,
    set: (v: string) => void,
    extra: { help?: string; type?: string; placeholder?: string; secret?: boolean; required?: boolean } = {},
  ) => (
    <div className="grid gap-1.5">
      <div className="flex items-center gap-1 text-sm leading-none">
        <Label htmlFor={`${id}-${key}`}>{label}</Label>
        {extra.required && <RequiredMark />}
      </div>
      <Input
        id={`${id}-${key}`}
        name={key}
        className="min-h-11 sm:min-h-9"
        type={extra.type ?? 'text'}
        data-secret={extra.secret ? '' : undefined}
        aria-required={extra.required || undefined}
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
    <Dialog open asks onOpenChange={(o) => !o && void close()}>
      {question}
      <DialogContent scroll className="sm:max-w-lg" data-slot="bucket-dialog">
        <DialogHeader className="pr-8">
          <DialogTitle>{from ? tb.editTitle : tb.setTitle}</DialogTitle>
          <DialogDescription className="sr-only">{tb.intro}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <form
            id={formId}
            onSubmit={submit}
            className="grid min-w-0 grid-cols-1 gap-3"
            aria-label={tb.title}
            noValidate
          >
            {field('endpoint', tb.endpoint, endpoint, setEndpoint, {
              help: tb.endpointHelp,
              placeholder: 'https://s3.example.com',
              required: true,
            })}
            <div className="grid min-w-0 items-start gap-3 sm:grid-cols-2">
              {field('region', tb.region, region, setRegion, { placeholder: 'eu-1', required: true })}
              {field('bucket', tb.bucket, name, setName, { placeholder: 'petalbook', required: true })}
            </div>
            {field('prefix', tb.prefix, prefix, setPrefix, { help: tb.prefixHelp, placeholder: 'pb/' })}
            <SwitchField
              label={tb.pathStyle}
              help={tb.pathStyleHelp}
              checked={pathStyle}
              onCheckedChange={setPathStyle}
            />
            <div className="grid min-w-0 gap-3" data-slot="bucket-keys">
              {keysShown ? (
                <>
                  <div className="grid min-w-0 items-start gap-3 sm:grid-cols-2">
                    {field('accessKey', tb.accessKey, accessKey, setAccessKey, { required: true })}
                    {field('secretKey', tb.secretKey, secretKey, setSecretKey, { type: 'password', required: true })}
                  </div>
                  <p className="text-xs text-muted-foreground">{tb.keysHelp}</p>
                  {from?.keySet && (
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
          </form>
        </DialogBody>
        {/* Beside the button, not at the end of the form: what was refused is seen however far the form is scrolled. */}
        <FormNotice>{error}</FormNotice>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => void close()}>
            {tb.cancel}
          </Button>
          <Button type="submit" form={formId} busy={put.isPending && tb.saving} disabled={incomplete}>
            {from ? tb.change : tb.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
