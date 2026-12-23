// A part of everybody as a whole percent. "<1%" for somebody who would round to none, "100%" for everybody only, "0%"
// for nobody.
export function shareOf(part: number, everybody: number): string {
  if (part <= 0 || everybody <= 0) return '0%'
  if (part >= everybody) return '100%'
  const percent = (part * 100) / everybody
  return percent < 1 ? '<1%' : `${Math.min(99, Math.round(percent))}%`
}
