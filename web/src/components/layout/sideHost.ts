import { createContext } from 'react'

// Where the administration puts its sections: in the app's sidebar, the one surface both have (layout/AppShell).
// Null while there is no such place (a phone, where each side has its own drawer); undefined with no shell around.
export const SideHost = createContext<HTMLElement | null | undefined>(undefined)
