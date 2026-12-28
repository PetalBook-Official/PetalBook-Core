// An address only this device, or an app on it, can open: it goes into no link or text that is sent.
const SCHEMES = /^(?:petalbook|blob|data|file|capacitor|app):/i
const HERE = /^(?:localhost|.*\.localhost|127(?:\.\d+){3}|\[::1\]|0\.0\.0\.0)$/i

export function isInnerAddress(address: string): boolean {
  if (SCHEMES.test(address) || /^\/device(?:\/|$)/.test(address)) return true
  if (!/^https?:/i.test(address) || !URL.canParse(address)) return false
  const url = new URL(address)
  return HERE.test(url.hostname) || /^\/device(?:\/|$)/.test(url.pathname)
}

// Whether an address may be given to somebody else: the web's, and not of this device alone.
export const isSendable = (address: string) => /^https?:\/\//i.test(address) && !isInnerAddress(address)
