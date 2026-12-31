// A phone's local place keeps its pages on the phone itself (docs/design/apps.md §6.8, "A phone without an account"):
// what the texts say of "this computer", which is the desktop's, reads "this device" there. It is done here, on the
// texts as they are picked (i18n/current), and not in every string.

const WORDS: [RegExp, string][] = [
  [/\bcomputer(s?)\b/g, 'device$1'],
  [/\bComputer(s?)\b/g, 'Device$1'],
  [/这台电脑|本机|本地电脑/g, '此设备'],
  [/电脑/g, '设备'],
  [/這台電腦|本地電腦|本機/g, '此裝置'],
  [/電腦/g, '裝置'],
]
const said = (text: string) => WORDS.reduce((out, [word, instead]) => out.replace(word, instead), text)

const done = new WeakMap<object, unknown>()

/** `value` with its words, in every message of it: also in what a message that is a function says. */
export function onDevice<T>(value: T): T {
  if (typeof value === 'string') return said(value) as T
  if (typeof value === 'function') {
    const call = value as unknown as (...args: unknown[]) => unknown
    return ((...args: unknown[]) => onDevice(call(...args))) as T
  }
  if (typeof value !== 'object' || value === null) return value
  const kept = done.get(value)
  if (kept !== undefined) return kept as T
  if (Array.isArray(value)) {
    const list = value.map((v: unknown) => onDevice(v))
    done.set(value, list)
    return list as T
  }
  // Only plain tables of texts: anything else (a pattern, a formatter) is as it was.
  const proto: unknown = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) return value
  const out = {} as Record<string, unknown>
  done.set(value, out)
  for (const [key, v] of Object.entries(value)) out[key] = onDevice(v)
  return out as T
}
