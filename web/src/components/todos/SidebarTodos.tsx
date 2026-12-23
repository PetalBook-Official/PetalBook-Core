import { NavLink, useLocation } from 'react-router'
import { useTodoDue } from '@/api/todos'
import { SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'
import { ttd } from '@/i18n/todos'
import { PAGE_ICONS } from '@/lib/pageIcons'
import { useTodosAvailable } from './useTodosAvailable'

// The sidebar's "To-dos" entry, after "Recent": it opens the list, with the count of overdue and due-today to-dos beside it.
// The count is asked with the bell's poll, and only while the window is in front.
export function SidebarTodos() {
  const { pathname } = useLocation()
  const available = useTodosAvailable()
  const count = useTodoDue(available).data ?? 0
  if (!available) return null
  return (
    <SidebarMenuItem className="pb-fade">
      <SidebarMenuButton
        isActive={pathname === '/todos'}
        render={<NavLink to="/todos" />}
        aria-label={count > 0 ? ttd.navDue(count) : undefined}
      >
        <PAGE_ICONS.todos />
        <span>{ttd.nav}</span>
      </SidebarMenuButton>
      {count > 0 && (
        <SidebarMenuBadge data-slot="todos-due" aria-hidden="true">
          {count >= 100 ? '99+' : count}
        </SidebarMenuBadge>
      )}
    </SidebarMenuItem>
  )
}
