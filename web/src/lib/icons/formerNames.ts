// The names Lucide no longer uses, each with the one it gave the same icon. A page, a folder or a link may have been
// given an icon by its former name: it stays valid and is drawn, and the picker finds the icon by it but offers only the
// name of today. scripts/lucide-names.mjs says which names are missing here after an upgrade of lucide-react.
export const FORMER_NAMES: Readonly<Record<string, string>> = {
  accessibility: 'person-wheelchair-mobility',
  bike: 'person-cycling',
  'link-2': 'link-horizontal',
  'link-2-off': 'link-horizontal-off',
  'navigation-2': 'navigation-vertical',
  'navigation-2-off': 'navigation-vertical-off',
  'person-standing': 'person-arms-spread',
  'square-split-horizontal': 'square-axis-vertical',
  'square-split-vertical': 'square-axis-horizontal',
  unlink: 'link-broken',
  'unlink-2': 'link-horizontal-broken',
}
