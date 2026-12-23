// The grid lines of a day chart: two or three, evenly spaced by a round step, the highest one at or above the largest
// value. Bytes are in binary units, with 256 and 512 for steps, so that twice or three times a step is never a thousand
// and something of a unit where it is one of the next.

const BYTE_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 256, 512]
const COUNT_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 250, 500]
export function gridOf(max: number, bytes: boolean): number[] {
  const units = bytes ? [1024, 1024 ** 2, 1024 ** 3, 1024 ** 4, 1024 ** 5] : [1, 1000, 1_000_000, 1_000_000_000]
  const steps = units.flatMap((u) => (bytes ? BYTE_STEPS : COUNT_STEPS).map((n) => n * u))
  const step = steps.find((s) => s * 3 >= max) ?? max / 3
  return Array.from({ length: Math.max(2, Math.ceil(max / step)) }, (_, i) => (i + 1) * step)
}
