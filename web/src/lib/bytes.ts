// A size for people: 10485760 -> "10 MB". Binary units, the way upload limits are set.
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = n / 1024
  let i = 0
  // What would be written as 1024 is one of the next unit.
  while (Math.round(v) >= 1024 && i < units.length - 1) {
    v = Math.max(1, v / 1024)
    i++
  }
  const text = v >= 100 || Number.isInteger(v) ? String(Math.round(v)) : v.toFixed(1)
  return `${text} ${units[i]}`
}

// --- a size typed as a number and a unit ---
// Settings that count bytes are typed as a number and a unit (base 1024, like formatBytes); what is sent is still the bytes.
export type SizeUnit = 'KB' | 'MB' | 'GB' | 'TB'
export const SIZE_UNITS: readonly SizeUnit[] = ['KB', 'MB', 'GB', 'TB']
export const SIZE_UNIT_BYTES: Record<SizeUnit, number> = { KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4 }

// The settings that count bytes, in one place (the definitions carry no unit).
export const SIZE_KEYS: ReadonlySet<string> = new Set([
  'quota.bytes',
  'quota.bytesPerPerson',
  'files.maxBytes',
  'drop.maxBytes',
  'drop.maxFileBytes',
  'storage.pinnedBytes',
  'storage.localSpaces.maxBytes',
  'storage.siteBudget',
  'exports.maxBytes',
  'exports.bytesPerPerson',
])
export const isSizeKey = (key: string) => SIZE_KEYS.has(key)

// The number and unit to show for a size: the largest unit in which it is whole or has one exact decimal place (1 GB,
// 1.5 GB, 1500 MB); for one that is not, the largest unit it fills, rounded to one decimal (a size under 1 KB: two). That
// text is for the eye alone: the bytes are kept until the person changes the number.
export function sizeParts(bytes: number | null): { text: string; unit: SizeUnit } {
  if (bytes === null || !Number.isFinite(bytes)) return { text: '', unit: 'GB' }
  if (bytes === 0) return { text: '0', unit: 'GB' }
  const down = [...SIZE_UNITS].reverse()
  for (const unit of down) {
    const u = SIZE_UNIT_BYTES[unit]
    if (bytes >= u && Number.isInteger(bytes) && (bytes * 10) % u === 0) {
      const v = bytes / u
      return { text: Number.isInteger(v) ? String(v) : v.toFixed(1), unit }
    }
  }
  const fit = down.find((unit) => bytes >= SIZE_UNIT_BYTES[unit])
  // Under 1 KB: in KB with two decimals, and never as 0 (the exact bytes are the field's title).
  if (!fit) return { text: String(Math.max(0.01, Math.round((bytes / 1024) * 100) / 100)), unit: 'KB' }
  // One decimal; a size that rounds up to 1024 of its unit is 1.0 of the next one.
  let at = SIZE_UNITS.indexOf(fit)
  if (Number((bytes / SIZE_UNIT_BYTES[fit]).toFixed(1)) >= 1024 && at < SIZE_UNITS.length - 1) at++
  const unit = SIZE_UNITS[at]
  return { text: (bytes / SIZE_UNIT_BYTES[unit]).toFixed(1), unit }
}

// What a number and a unit make: bytes; null for an empty text (no limit); undefined for a text that is no size.
export function sizeToBytes(text: string, unit: SizeUnit): number | null | undefined {
  const t = text.trim()
  if (t === '') return null
  if (!/^\d+(\.\d+)?$/.test(t)) return undefined
  const n = Math.round(Number(t) * SIZE_UNIT_BYTES[unit])
  return Number.isSafeInteger(n) ? n : undefined
}
