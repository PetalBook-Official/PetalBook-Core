// The time that has passed, asleep or awake. performance.now() alone is not moved by a change of the date, but on macOS
// and Linux it stands still while the computer sleeps; the date goes on. So the date counts where it runs ahead of it:
// that was a sleep. (Or somebody set the date forward, which is then taken for one: what is on its way is asked for
// again, and nothing is lost.)

// The date is corrected by a little all the time, in milliseconds.
const CORRECTION = 1_000

export function createClock(up: () => number, date: () => number) {
  let last = up()
  let ahead = date() - last
  let slept = 0
  const look = () => {
    const t = up()
    const next = date() - t
    if (t < last || next < ahead) ahead = next
    else if (next - ahead > CORRECTION) {
      slept += next - ahead
      ahead = next
    }
    last = t
    return t
  }
  return {
    now: () => look() + slept,
    // Of that, what performance.now() did not count.
    slept: () => {
      look()
      return slept
    },
  }
}

export const clock = createClock(
  () => performance.now(),
  () => Date.now(),
)
