import { useParams, useSearchParams } from 'react-router'
import { useSpaces } from '@/api/hooks'
import { PageListView } from '@/components/PageListView'
import { AllSpacesSearchView } from '@/components/search/AllSpacesSearchView'
import { ScopeSwitch, type SearchScope } from '@/components/search/AllSpaces'
import { paramsFromQuery } from '@/components/search/searchModel'

export function RecentList() {
  return <PageListView source={{ kind: 'recent' }} />
}

// `f/*` and `t/*` carry the path as a splat: the root folder is "/f" with an
// empty splat, and a tag may itself contain slashes.
export function FolderList() {
  const folder = useParams()['*'] ?? ''
  return <PageListView source={{ kind: 'folder', folder }} />
}

export function TagList() {
  const tag = useParams()['*'] ?? ''
  return <PageListView source={{ kind: 'tag', tag }} />
}

// The full results page of the search dialog: the text, and the filters the
// dialog had, in the address. With `scope=all` it is the search over every
// space, by space; the switch is there for a person who has more than one.
export function SearchList() {
  const [params, setParams] = useSearchParams()
  const { text, extra } = paramsFromQuery(params)
  const several = (useSpaces().data?.spaces.length ?? 0) > 1
  const scope: SearchScope = several && params.get('scope') === 'all' ? 'all' : 'here'
  const setScope = (v: SearchScope) => {
    const next = new URLSearchParams(params)
    if (v === 'all') next.set('scope', 'all')
    else next.delete('scope')
    setParams(next, { replace: true })
  }
  const switcher = several ? <ScopeSwitch value={scope} onChange={setScope} /> : null
  if (scope === 'all') return <AllSpacesSearchView q={text} switcher={switcher} />
  return <PageListView source={{ kind: 'search', q: text, filters: extra }} above={switcher} />
}
