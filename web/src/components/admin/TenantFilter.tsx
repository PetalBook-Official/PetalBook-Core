import { useState } from 'react'
import { useTenantSearch } from '@/api/admin'
import { Label } from '@/components/ui/label'
import { SearchCombobox, type ComboOption } from '@/components/ui/search-combobox'
import { tsec } from '@/i18n/security'
import { tt } from '@/i18n/tenants'
import { useDebounced } from '@/lib/useDebounced'

const ts = tt.settings
// How long the typing rests before the server is asked.
const PAUSE_MS = 250

// The audit log's filter by organization, picked from a search and not from a menu of all of them, as the Settings
// page's TenantPicker does. `value` is the id picked ('' is every organization), `name` its name.
export function TenantFilter({ value, name, onPick }: { value: string; name: string; onPick: (id: string) => void }) {
  const ta = tsec.audit
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const q = useDebounced(typed.trim(), PAUSE_MS)
  const found = useTenantSearch(q, open)
  const options: ComboOption[] = [
    ...(typed.trim() === '' ? [{ id: '', label: ta.allTenants }] : []),
    ...(found.data?.items ?? []).map((t) => ({ id: t.id, label: t.name, sub: t.slug })),
  ]
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1" data-slot="audit-tenant">
      <Label htmlFor="audit-tenant-pick" className="shrink-0 whitespace-nowrap">
        {ta.tenant}
      </Label>
      <SearchCombobox
        id="audit-tenant-pick"
        slot="audit-tenant"
        label={ta.tenant}
        className="w-72 max-w-full"
        value={value}
        valueLabel={value === '' ? ta.allTenants : name}
        options={options}
        placeholder={ts.pickPlaceholder}
        status={{ loading: ts.pickLoading, failed: ts.pickFailed, results: ts.pickResults }}
        none={ts.pickNone}
        more={found.data?.next ? ts.pickMore : ''}
        loading={found.isFetching || typed.trim() !== q}
        failed={found.isError}
        onQuery={setTyped}
        onOpenChange={setOpen}
        onSelect={onPick}
      />
    </div>
  )
}
