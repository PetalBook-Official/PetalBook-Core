import { useEffect, useState } from 'react'
import { connection } from '@/api/exchange'

// Whether the system says there is no network. It only picks what is said; whether PetalBook can be reached is the
// pings' to decide. So once the system takes it back, the words stay until a ping has failed all the same: what comes
// back meanwhile takes the notice away without another reason in between.
export function useSystemOffline() {
  const [offline, setOffline] = useState(() => navigator.onLine === false)
  useEffect(() => {
    let stop: (() => void) | undefined
    const release = () => {
      stop?.()
      stop = undefined
    }
    const gone = () => {
      release()
      setOffline(true)
    }
    const came = () => {
      release()
      if (connection.state() !== 'away') return setOffline(false)
      stop = connection.onTrouble(() => {
        release()
        setOffline(false)
      })
    }
    window.addEventListener('offline', gone)
    window.addEventListener('online', came)
    return () => {
      release()
      window.removeEventListener('offline', gone)
      window.removeEventListener('online', came)
    }
  }, [])
  return offline
}
