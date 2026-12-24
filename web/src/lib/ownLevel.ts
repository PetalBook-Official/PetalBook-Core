// Whether a repository of one's own is what the administrators' settings suggest.

import type { MySetting, OwnLevel } from '@/api/types'

const LEVELS: readonly OwnLevel[] = ['off', 'suggest', 'new', 'all']

// The level the server names among the settings that apply, undefined when it names none.
export function levelOf(settings: MySetting[]): OwnLevel | undefined {
  const value = settings.find((x) => x.key === 'storage.remotes.scope')?.effective
  return LEVELS.find((x) => x === value)
}

// A repository of one's own is offered first and recommended. A server that names no level has the default, `suggest`.
export const ownFirst = (level: OwnLevel | undefined) => level !== 'off'
