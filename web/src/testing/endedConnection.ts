import type { Connection } from '@/lib/connection'

// The connection of an app that a test starts and ends within one page. Away, it asks for the server again for ever, and
// after the last test of a file that is where there is no window any more ("window is not defined").
let watched: { connection: Connection; timers: Set<ReturnType<typeof setTimeout>> }[] = []

// Called for each copy of the app, before it does anything.
export function watchConnection(connection: Connection) {
  const timers = new Set<ReturnType<typeof setTimeout>>()
  const later = connection.later.bind(connection)
  connection.later = (fn, ms) => {
    const timer = later(() => {
      timers.delete(timer)
      fn()
    }, ms)
    timers.add(timer)
    return timer
  }
  watched.push({ connection, timers })
}

// The app is over: its connection hears nothing more, and nothing it had set for later comes. (Not spies: a test file
// that restores its mocks would wake it again.)
export function endConnections() {
  for (const { connection, timers } of watched) {
    timers.forEach(clearTimeout)
    connection.heard = () => undefined
    connection.later = () => undefined as never
  }
  watched = []
}
