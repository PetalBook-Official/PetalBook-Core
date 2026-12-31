import { useState } from 'react'
import { useTenantSearch } from '@/api/admin'
import { Label } from '@/components/ui/label'
import { SearchCombobox, type ComboOption } from '@/components/ui/search-combobox'
import { tt } from '@/i18n/tenants'
import { HOME_TENANT } from '@/lib/currentTenant'
import { useDebounced } from '@/lib/useDebounced'
import { useSettingsDraft } from './settings/draft'

const ts = tt.settings

// How long the typing rests before the server is asked.
const PAUSE_MS = 250

// The organization whose layer the Settings page shows, picked from a search and not from a list of all of them (a site
// may have very many): the server finds the first few whose name or slug holds what is typed. `value` is the id picked
// ('' is the whole site, with no organization), `name` its name. With changes in the layer on show, another pick asks
// first, and what was typed in the organization's rows is given up with it.
export function TenantPicker({
  value,
  name,
  onPick,
}: {
  value: string
  name: string
  onPick: (id: string, name: string) => void
}) {
  const draft = useSettingsDraft()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const q = useDebounced(typed.trim(), PAUSE_MS)
  const found = useTenantSearch(q, open)
  // The default organization has no layer of its own (it follows the site's): it is not offered.
  const rows = (found.data?.items ?? []).filter((t) => t.id !== HOME_TENANT)
  // The whole site is the first entry of the list as it starts; a search is of organizations only.
  const options: ComboOption[] = [
    ...(typed.trim() === '' ? [{ id: '', label: ts.siteWide }] : []),
    ...rows.map((t) => ({ id: t.id, label: t.name, sub: t.slug })),
  ]
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1" data-slot="tenant-pick">
      <Label htmlFor="settings-tenant-pick" className="shrink-0 whitespace-nowrap">
        {ts.tenantPick}
      </Label>
      <SearchCombobox
        id="settings-tenant-pick"
        slot="tenant-pick"
        label={ts.tenantPick}
        className="w-72 max-w-full"
        value={value}
        valueLabel={value === '' ? ts.siteWide : name}
        options={options}
        placeholder={ts.pickPlaceholder}
        status={{ loading: ts.pickLoading, failed: ts.pickFailed, results: ts.pickResults }}
        none={ts.pickNone}
        more={found.data?.next ? ts.pickMore : ''}
        loading={found.isFetching || typed.trim() !== q}
        failed={found.isError}
        onQuery={setTyped}
        onOpenChange={setOpen}
        onSelect={async (id) => {
          const chosen = options.find((o) => o.id === id)
          if (id === value) return
          if (draft && !(await draft.mayLeave())) return
          // What was typed in this tenant's rows is given up, not kept for when it is picked again.
          draft?.forget('tenant:')
          onPick(id, chosen?.label ?? '')
        }}
      />
    </div>
  )
}
