import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { tt } from '@/i18n/tenants'
import { adminPath } from '@/lib/urls'
import { GROUP_IDS } from './settings/categories'

// The default organisation's settings: it has none of its own (it follows the site's, and the server refuses every
// write of its layer with default_follows_site). With `link`, for a site administrator, the site's settings are a link
// away. Shown in its console (in its scope, or its own administrator's) and on the site's page of the organisation.
export function DefaultSettings({ link }: { link: boolean }) {
  return (
    <div data-slot="default-settings" className="grid gap-3 rounded-lg border bg-muted/30 p-4 text-sm">
      <p className="font-medium">{tt.scope.defaultSettings.title}</p>
      <p className="text-muted-foreground">{tt.scope.defaultSettings.body}</p>
      {link && (
        <Button
          render={<Link to={adminPath('settings', GROUP_IDS[0])} />}
          nativeButton={false}
          variant="outline"
          className="h-10 w-fit lg:h-8"
        >
          {tt.scope.defaultSettings.link}
        </Button>
      )}
    </div>
  )
}
