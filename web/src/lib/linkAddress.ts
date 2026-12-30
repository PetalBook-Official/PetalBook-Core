// What a link of the site may lead to (docs/api.md, "Links"): an https page or an email address. The server decides; the
// form asks here first, and what was remembered becomes a link only if it passes.

export const LINK_ADDRESS_MAX = 500
const MAILBOX = /^[^\s:/?#&%<>"',;@\\]+@[^\s:/?#&%<>"',;@\\]+$/
// Spaces, control characters and backslashes, which a browser would read as something else than what is seen.
// eslint-disable-next-line no-control-regex -- they are what is looked for
const ODD = /[\s\u0000-\u001f\u007f-\u009f\\]/

export const isPage = (url: string): boolean => {
  if (!/^https:\/\//i.test(url) || url.length > LINK_ADDRESS_MAX || ODD.test(url)) return false
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.hostname !== '' && u.username === '' && u.password === ''
  } catch {
    return false
  }
}

/** Whether it is an address the server lets an administrator set: `https://…`, or `mailto:` and one bare address. */
export const isLinkAddress = (url: string): boolean =>
  isPage(url) || (url.startsWith('mailto:') && url.length <= 7 + 254 && MAILBOX.test(url.slice(7)))

/** What was typed, as it is sent: an email address becomes a mailto: address. */
export const addressTyped = (text: string): string => {
  const at = text.trim()
  return MAILBOX.test(at) ? `mailto:${at}` : at
}

/** The address as a person reads it. */
export const addressShown = (url: string): string => url.replace(/^mailto:/, '')
