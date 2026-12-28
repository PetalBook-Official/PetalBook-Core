import { useId, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { FileText, Paperclip, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import type { DeviceStorage } from '@/api/types'
import { NativeSelect } from '@/components/ui/native-select'
import { Slider } from '@/components/ui/slider'
import { tds } from '@/i18n/deviceStorage'
import { formatBytes } from '@/lib/bytes'
import { keepAttachments, limitStops, stopOf } from '@/lib/deviceStorage'
import { keepPagesFor, pageDays } from '@/lib/lastAnswers'
import { shellIdentity } from '@/lib/shell'
import { SettingsSection } from '../SettingsParts'
import { ATTACHMENTS, OPENED } from './kinds'

// What goes by itself: what was not used for a time, a row a kind, and what is over the largest size of the cache.

type Attachments = NonNullable<DeviceStorage['attachments']>
const TIMES = [7, 30, 90, 0]
const timeName = (days: number) =>
  days === 7
    ? tds.afterWeek
    : days === 30
      ? tds.afterMonth
      : days === 90
        ? tds.afterQuarter
        : days === 0
          ? tds.never
          : tds.afterDays(days)

function TimeRow({
  Icon,
  hue,
  label,
  days,
  onChange,
}: {
  Icon: LucideIcon
  hue: string
  label: string
  days: number
  onChange: (days: number) => void
}) {
  const id = useId()
  return (
    <div data-slot="keep-time" className="flex min-h-9 items-center gap-3 py-1 pointer-coarse:min-h-row">
      <span aria-hidden="true" className={`flex size-7 shrink-0 items-center justify-center rounded-md ${hue}`}>
        <Icon className="size-4 text-storage-mark" />
      </span>
      <label htmlFor={id} className="min-w-0 flex-1 text-sm break-words">
        {label}
      </label>
      <NativeSelect id={id} value={days} onChange={(e) => onChange(Number(e.target.value))} className="w-36">
        {/* One that was set elsewhere is there too. */}
        {(TIMES.includes(days) ? TIMES : [...TIMES, days]).map((n) => (
          <option key={n} value={n}>
            {timeName(n)}
          </option>
        ))}
      </NativeSelect>
    </div>
  )
}

export function AutoSections({ attachments, onPages }: { attachments: Attachments; onPages: () => void }) {
  const qc = useQueryClient()
  const save = useMutation({
    mutationFn: keepAttachments,
    // One after the other, in the order they were chosen.
    scope: { id: 'storage-keeping' },
    onSuccess: ({ limit, keepDays, freed }) => {
      qc.setQueryData<DeviceStorage>(['deviceStorage', 'here'], (old) =>
        old?.attachments ? { ...old, attachments: { ...old.attachments, limit, keepDays } } : old,
      )
      if (freed > 0) toast.success(tds.freed(formatBytes(freed)))
      void qc.invalidateQueries({ queryKey: ['deviceStorage', 'here'] })
      void qc.invalidateQueries({ queryKey: ['deviceStorage', 'files'] })
    },
    // What was chosen may hold all the same (503: the app was put away meanwhile), so it is read again.
    onError: () => {
      toast.error(tds.saveFailed)
      void qc.invalidateQueries({ queryKey: ['deviceStorage', 'here'] })
    },
  })
  // What is on its way is shown.
  const said = save.isPending ? save.variables : undefined
  const limit = said?.limit ?? attachments.limit
  const keepDays = said?.keepDays ?? attachments.keepDays!
  const [pages, setPages] = useState(pageDays)
  const keepPages = async (days: number) => {
    setPages(days)
    const freed = await keepPagesFor(days)
    if (freed > 0) toast.success(tds.freed(formatBytes(freed)))
    onPages()
  }
  const stops = limitStops(shellIdentity()?.platform === 'desktop')
  return (
    <>
      <SettingsSection title={tds.auto}>
        <div className="flex flex-col">
          <TimeRow
            Icon={Paperclip}
            hue={ATTACHMENTS.line}
            label={tds.attachments}
            days={keepDays}
            onChange={(days) => save.mutate({ keepDays: days })}
          />
          <TimeRow
            Icon={FileText}
            hue={OPENED.line}
            label={tds.opened}
            days={pages}
            onChange={(d) => void keepPages(d)}
          />
        </div>
        <p className="text-xs text-muted-foreground">{tds.autoHelp}</p>
      </SettingsSection>
      <SettingsSection title={tds.maxSize}>
        <div data-slot="cache-limit">
          <Slider
            label={tds.maxSize}
            stops={stops.map((n) => (n ? formatBytes(n) : tds.noLimit))}
            value={stopOf(stops, limit)}
            onCommit={(i) => save.mutate({ limit: stops[i] })}
          />
        </div>
        <p className="text-xs text-muted-foreground">{tds.maxSizeHelp}</p>
      </SettingsSection>
    </>
  )
}
