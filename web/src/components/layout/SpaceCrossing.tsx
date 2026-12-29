import type { ReactNode } from 'react'
import { matchPath } from 'react-router'
import { BetweenSpaces } from '@/components/ui/motion'
import { usePagePath } from './usePagePath'

// The space whose page is at an address: '' for the way to the one used last, which an organization that is entered
// begins with, and null for a page of no space.
const placeAt = (path: string) => (path === '/' ? '' : (matchPath('/s/:space/*', path)?.params.space ?? null))

// Around all that a change of space or of organization makes anew.
export function SpaceCrossing({ children }: { children: ReactNode }) {
  return <BetweenSpaces place={placeAt(usePagePath())}>{children}</BetweenSpaces>
}
