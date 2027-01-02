// What waits of the shared content, for the rows on Home, and how its box is opened (SharedNote).

import { createContext, useContext } from 'react'

export interface Shared {
  // Items that need the person.
  unsaved: string[]
  // Items that go by themselves once there is a connection.
  waiting: string[]
  open: (ids: string[]) => void
}

export const SharedContext = createContext<Shared | null>(null)
export const useShared = () => useContext(SharedContext)
