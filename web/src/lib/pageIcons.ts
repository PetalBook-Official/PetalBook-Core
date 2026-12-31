import {
  ArrowRightLeft,
  Share2,
  Bell,
  CircleUserRound,
  Clock,
  Folder,
  House,
  Layers,
  ListChecks,
  Search,
  SearchCheck,
  Tag,
  Upload,
  type LucideIcon,
} from 'lucide-react'

// The icon of each page that has a name of its own, in the top bar and wherever else it is named: one list, so that the
// bar and the sidebar show the same one.
export const PAGE_ICONS = {
  home: House,
  recent: Clock,
  notifications: Bell,
  me: CircleUserRound,
  todos: ListChecks,
  drop: ArrowRightLeft,
  shared: Share2,
  spaces: Layers,
  tags: Tag,
  folders: Folder,
  search: Search,
  import: Upload,
  check: SearchCheck,
} satisfies Record<string, LucideIcon>
