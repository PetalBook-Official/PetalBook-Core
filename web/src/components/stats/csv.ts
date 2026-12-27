// A CSV file of a list as the page has it, for a spreadsheet.

import { saveBlob } from '@/lib/saveBlob'

// A cell. A text a spreadsheet would read as a formula gets an apostrophe before it; one with a comma, a quote or a
// line break is quoted.
export function csvCell(v: string | number): string {
  if (typeof v === 'number') return String(v)
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

// The mark at the start has a spreadsheet read the file as UTF-8.
export const csvText = (rows: (string | number)[][]): string =>
  `\uFEFF${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`

export const saveFile = (name: string, text: string) =>
  saveBlob(name, new Blob([text], { type: 'text/csv;charset=utf-8' }))
