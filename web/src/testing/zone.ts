import { vi } from 'vitest'

// Makes the browser's own time zone (Intl.DateTimeFormat().resolvedOptions().timeZone) the given one, for a test that
// decides by the person's local day. The runtime's zone cannot be changed from inside a test worker; the code that reads
// it names the zone it formats in, so this is all it takes. Undo with vi.restoreAllMocks().
export function fixBrowserZone(zone: string): void {
  const real = Intl.DateTimeFormat.prototype.resolvedOptions
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...real.call(this), timeZone: zone }
  })
}
