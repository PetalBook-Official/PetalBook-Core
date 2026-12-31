import { createContext, useContext } from 'react'

// The place in the bar around a shared page where the editor says whether the text is saved: the bar gives it, the
// editor draws in it.
export const StatusSlot = createContext<(place: HTMLElement | null) => void>(() => {})
export const useStatusSlot = () => useContext(StatusSlot)
