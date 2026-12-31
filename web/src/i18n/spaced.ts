// A space stands between Chinese and Latin text or numbers, and nowhere else.
export const spaced = (s: string) =>
  s
    .replace(/(?<=\P{ASCII}) (?=\P{ASCII})/gu, '')
    .replace(/([A-Za-z0-9])或/g, '$1 或')
    .replace(/或([A-Za-z0-9])/g, '或 $1')
