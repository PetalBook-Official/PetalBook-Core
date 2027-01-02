// What the site's storage connects to, one line each with its state at the end: the GitHub organization that is the
// storage the site provides, the bucket for attachments, and the platforms spaces may keep a copy on. A line opens on all
// there is of it; `?open=site` or `?open=bucket` in the address opens that one.

import { useSearchParams } from 'react-router'
import { CircleAlert } from 'lucide-react'
import { useSiteBucket } from '@/api/siteBucket'
import { useSiteStorageTarget } from '@/api/siteStorage'
import { tb } from '@/i18n/bucket'
import { tss } from '@/i18n/siteStorage'
import { tst } from '@/i18n/storageTarget'
import { ConnectionsSection } from './ConnectionsSection'
import { SettingLine } from './SettingsPanel'
import { SiteBucket } from './SiteBucket'
import { SiteStorageTarget } from './SiteStorageTarget'

const ROWS: Record<string, string> = { site: 'storage:site', bucket: 'storage:bucket' }

export function StorageConnections() {
  const [params] = useSearchParams()
  const open = params.get('open') ?? ''
  return (
    <div className="grid w-full max-w-3xl min-w-0 grid-cols-1">
      <ConnectionsSection
        asked={Object.hasOwn(ROWS, open) ? ROWS[open] : undefined}
        before={
          <>
            <SiteStorageLine />
            <BucketLine />
          </>
        }
      />
    </div>
  )
}

function Line({
  id,
  name,
  help,
  value,
  failing,
  children,
}: {
  id: string
  name: string
  help: string
  value: string
  failing: boolean
  children: React.ReactNode
}) {
  return (
    <SettingLine
      rowId={id}
      settingKey={id}
      name={name}
      help={help}
      value={value}
      valueIcon={failing && <CircleAlert aria-hidden="true" className="size-4 shrink-0 text-destructive" />}
      changed={false}
      undoDisabled
      onUndo={() => {}}
      message={null}
    >
      {children}
    </SettingLine>
  )
}

function SiteStorageLine() {
  const targets = useSiteStorageTarget()
  const target = targets.data?.target
  return (
    <Line
      id="storage:site"
      name={tss.title}
      help={tss.intro}
      value={targets.data ? (target ? `${target.owner} · ${tst.states[target.state]}` : tb.notSet) : ''}
      failing={target?.state === 'broken'}
    >
      <SiteStorageTarget />
    </Line>
  )
}

function BucketLine() {
  const q = useSiteBucket()
  const bucket = q.data?.bucket
  return (
    <Line
      id="storage:bucket"
      name={tb.title}
      help={tb.intro}
      value={q.data ? (bucket ? tb.states[bucket.state] : tb.notSet) : ''}
      failing={bucket?.state === 'failing'}
    >
      <SiteBucket />
    </Line>
  )
}
