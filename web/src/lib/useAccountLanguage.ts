import { useEffect, useRef } from 'react'
import { adoptAccountLanguage } from '@/i18n'

// A person who signs in where they have not chosen a language takes the one their account has (saved, one reload). It
// is decided at sign-in only: when the session is first read with someone in it, or when nobody was signed in and
// someone is now. A language the account takes on another device while this page is open does not move this page.
// `userId` is null when nobody is signed in (or the tab views the app as a person, who is not this browser's).
export function useAdoptAccountLanguage(loaded: boolean, userId: string | null, accountLang: string | undefined): void {
  const was = useRef<string | null | undefined>(undefined)
  const lang = useRef(accountLang)
  useEffect(() => {
    lang.current = accountLang
  })
  useEffect(() => {
    if (!loaded) return
    const before = was.current
    was.current = userId
    if (userId !== null && userId !== before) adoptAccountLanguage(lang.current, userId)
  }, [loaded, userId])
}
