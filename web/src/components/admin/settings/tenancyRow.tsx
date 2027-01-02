// What the switch for more organizations than one says beside its value: what it means for their data, and how many
// there are now.

import { useTenancy } from '@/api/admin'
import { tt } from '@/i18n/tenants'
import type { RowExtra } from '../SettingsPanel'

export function useTenancyRow(on: boolean): (key: string) => RowExtra | undefined {
  const count = useTenancy(on).data?.tenants
  return (key) =>
    on && key === 'features.tenancy'
      ? {
          help: `${tt.tenancy.help} ${tt.tenancy.isolation}`,
          below: () =>
            count === undefined ? null : (
              <p className="px-3 pb-2 text-xs text-muted-foreground" data-slot="tenant-count">
                {tt.tenancy.count(count)}
              </p>
            ),
        }
      : undefined
}
