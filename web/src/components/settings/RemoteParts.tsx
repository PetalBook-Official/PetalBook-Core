// What the settings of a space's repository are made of, on a server and on this computer (LocalRemote): the state of the
// connection, a notice about it, and the public key to give the repository.

import { useRef, useState } from 'react'
import { Check, CircleAlert, CirclePause, Cloud, CloudOff, Copy } from 'lucide-react'
import type { RemoteState } from '@/api/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { CARD_EDGE } from '@/lib/density'
import { t } from '@/i18n'

const STATE_ICON: Record<RemoteState, typeof Cloud> = {
  ok: Cloud,
  offline: CloudOff,
  rewritten: CirclePause,
  error: CircleAlert,
}

export function StateBadge({ state }: { state: RemoteState }) {
  const Icon = STATE_ICON[state]
  return (
    <Badge
      variant={state === 'ok' ? 'secondary' : state === 'error' ? 'destructive' : 'outline'}
      className={state === 'offline' || state === 'rewritten' ? 'border-warning text-warning' : ''}
    >
      <Icon />
      {t.remote.state[state]}
    </Badge>
  )
}

export function Notice({
  icon: Icon,
  title,
  body,
  error,
  tone = 'warning',
}: {
  icon: typeof Cloud
  title: string
  body: string
  error?: string
  tone?: 'warning' | 'error'
}) {
  return (
    <div
      role="alert"
      className={`grid gap-1 rounded-lg border p-3 text-sm ${tone === 'error' ? 'border-destructive/40 bg-destructive/5' : 'border-warning/50 bg-warning/5'} ${CARD_EDGE}`}
    >
      <p className="flex items-center gap-1.5 font-medium">
        <Icon className="size-4 shrink-0" />
        {title}
      </p>
      {error && <p className="font-mono text-xs break-words">{error}</p>}
      <p className="text-muted-foreground">{body}</p>
    </div>
  )
}

export function PublicKey({
  publicKey,
  fingerprint,
  title,
}: {
  publicKey: string
  fingerprint: string
  title: string
}) {
  const area = useRef<HTMLTextAreaElement>(null)
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  const copy = async () => {
    setFailed(false)
    try {
      await navigator.clipboard.writeText(publicKey)
      setCopied(true)
    } catch {
      // No clipboard permission: select it so Ctrl+C works.
      area.current?.select()
      setFailed(true)
    }
  }
  return (
    <div className={`grid gap-2 rounded-lg border p-3 ${CARD_EDGE}`} role="group" aria-label={title}>
      <h3 className="text-sm font-medium">{t.remote.addKeyTitle}</h3>
      <Textarea
        ref={area}
        readOnly
        rows={3}
        value={publicKey}
        aria-label={t.remote.publicKey}
        className="font-mono text-xs break-all"
        onFocus={(e) => e.currentTarget.select()}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"

          onClick={() => void copy()}
        >
          {copied ? <Check /> : <Copy />}
          {copied ? t.remote.copied : t.remote.copyKey}
        </Button>
        <span role="status" className="text-xs text-destructive">
          {failed ? t.remote.copyFailed : ''}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">{t.remote.addKeyHow}</p>
      <p className="text-xs text-muted-foreground">
        {t.remote.fingerprint}
        {t.fmt.colon}
        <code className="font-mono break-all">{fingerprint}</code>
      </p>
    </div>
  )
}
