import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './lib/viewAsBoot'
import './index.css'
import App, { queryClient, readSignInPage } from './App.tsx'
import { installAppReady } from './lib/appReady'
import { installFieldInView } from './lib/fieldInView'
import { installFocusRing } from './lib/focusRing'
import { installIconSize } from './lib/iconSize'
import { installKeyboardAway } from './lib/keyboardAway'
import { installLastPointer } from './lib/lastPointer'
import { readyIcons } from './lib/linkIcons'
import { pageData } from './lib/pageData'
import { startFromDevice } from './lib/lastAnswers'
import { installOwnLinks } from './lib/ownLinks'
import { inShell, setShellLanguage } from './lib/shell'
import { installStaleChunkHandler } from './lib/staleChunk'
import { installStillBehind } from './lib/stillBehind'
import { installTitleBar } from './lib/titleBar'
import { installWindowEdges } from './lib/windowEdges'
import { isOtherLanguage, lang } from './i18n/current'

installStaleChunkHandler()
// Before the first render: the rows at the window's top ask as they mount whether the window has a title bar.
installTitleBar()
// Another language is another load of the page (i18n/current.ts), so once is enough.
setShellLanguage(lang)
// So that the first page drawn already reaches the window's edges.
installWindowEdges()
// The page behind a sheet stays where it is as the keyboard comes.
installStillBehind()
// A field of the page itself is moved only where the keyboard would hide it.
installFieldInView()
// Icons as large as the text, where the system makes that larger.
installIconSize()
// A tap beside a field, or a drag of the page, puts a touch screen's keyboard away.
installKeyboardAway()
// A link held in an app does not show its address.
installOwnLinks()
// What shows on hover, for a mouse attached to a touch screen.
installLastPointer()
// The focus ring is drawn for the keyboard alone.
installFocusRing()

const root = document.getElementById('root')!
installAppReady(root)
const draw = () =>
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
// A page written for a visitor without a session: the first thing drawn has all that is known, and nothing in it comes
// or moves afterwards. So the sign-in page's code, the links' pictures and the font are waited for, though not long.
function beforeFirstDraw(): Promise<unknown> | null {
  const data = pageData()
  if (!data) return null
  const ready = Promise.all([
    readSignInPage(),
    readyIcons(data.answer.links),
    document.fonts?.load('500 1em "Geist Variable"'),
  ])
  return Promise.race([ready, new Promise((late) => setTimeout(late, FIRST_DRAW_MS))])
}
const FIRST_DRAW_MS = 3000

// An app begins with what is on the device; reading that takes a moment, and never long. Its language may be among it.
if (inShell()) void startFromDevice(queryClient).finally(() => (isOtherLanguage() ? window.location.reload() : draw()))
else {
  const first = beforeFirstDraw()
  if (first) void first.then(draw, draw)
  else draw()
}
