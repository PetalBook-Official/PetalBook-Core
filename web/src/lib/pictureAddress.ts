// What may be typed as a picture's address. Markdown takes any text there, and so does a page: an http or https
// address, a picture written into the address itself (data:image/...), or a path to a file of the space. An address
// with any other scheme (javascript:, file: ...) is refused.

export type PictureAddress = { value: string; why?: undefined } | { value?: undefined; why: 'empty' | 'refused' }

export function pictureAddress(typed: string): PictureAddress {
  const value = typed.trim()
  if (!value) return { why: 'empty' }
  // A scheme is read with the blanks and controls taken out, as whatever opens an address reads it.
  // eslint-disable-next-line no-control-regex
  const read = value.replace(/[\u0000-\u0020]+/g, '')
  if (/^[a-z][a-z0-9+.-]*:/i.test(read) && !/^(https?:|data:image\/)/i.test(read)) return { why: 'refused' }
  return { value }
}
