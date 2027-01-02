import { X } from 'lucide-react'
import { useAdminDaily } from '@/api/admin'
import { ErrorState } from '@/components/common'
import { Label } from '@/components/ui/label'
import { RequiredMark } from '@/components/ui/field-mark'
import { t } from '@/i18n'
import { LanguagePicker } from './LanguagePicker'
import { d } from './words'

// The languages of the daily text's settings: those there are, each to be taken away, and the picker for one more.
export function DailyLanguages({
  value,
  disabled,
  onChange,
}: {
  value: string[]
  disabled: boolean
  onChange: (v: string[]) => void
}) {
  const q = useAdminDaily()
  return (
    <div className="grid min-w-0 gap-3" data-edits="daily.languages">
      <ul className="flex flex-wrap items-center gap-1.5" aria-label={d.languagesTitle}>
        <li className="rounded-full border px-2.5 py-0.5 text-sm text-muted-foreground">{d.allLanguages}</li>
        {value.map((l) => (
          <li key={l} className="flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-2.5 text-sm">
            {l}
            <button
              type="button"
              aria-label={d.removeLanguage(l)}
              title={d.removeLanguage(l)}
              disabled={disabled}
              onClick={() => onChange(value.filter((x) => x !== l))}
              className="inline-flex size-7 items-center justify-center rounded-full hover:bg-muted sm:size-5"
            >
              <X className="size-3" />
            </button>
          </li>
        ))}
      </ul>
      {q.isError ? (
        <ErrorState
          error={q.error}
          message={t.fmt.labeled(d.loadFailed, q.error.message)}
          onRetry={() => void q.refetch()}
        />
      ) : (
        <div className="grid gap-1.5">
          <Label htmlFor="daily-lang">
            {d.languageCode}
            <RequiredMark />
          </Label>
          <LanguagePicker
            id="daily-lang"
            required
            known={q.data?.knownLanguages ?? []}
            taken={value}
            disabled={disabled}
            onPick={(tag) => onChange([...value, tag])}
          />
        </div>
      )}
    </div>
  )
}
