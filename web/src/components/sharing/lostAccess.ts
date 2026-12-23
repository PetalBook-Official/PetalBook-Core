import { createContext } from 'react'

// Whether the access to the space went away while one of its pages was open (SpaceGate): the page keeps its text on
// screen, read only, and says so.
export const LostAccess = createContext(false)
