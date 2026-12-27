import { clientOs } from './clientInfo'
import { isPrivate } from './privateEntry'

// iOS, in every browser as in the app, shows its own picture of the page before under the finger that goes back. Where the
// entry of that page says that the page looks after its scroll itself, and it was scrolled, it shows an empty ground
// instead. So the entry that is left says otherwise, and the new one, and one that is come back to (lib/navPlaces), say it
// again. Not one that shows a secret: nothing asks for a picture of that.

/** Makes the next entry of the history. Whatever makes one goes through here: a page, and the step of a layer. */
export function withPicture(push: () => void) {
  const { history } = window
  if (history.scrollRestoration !== 'manual' || clientOs() !== 'ios' || isPrivate()) return push()
  history.scrollRestoration = 'auto'
  try {
    push()
  } finally {
    history.scrollRestoration = 'manual'
  }
}
