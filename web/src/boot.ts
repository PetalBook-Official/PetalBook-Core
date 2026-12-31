// The first script of the page (index.html). The texts are read as the modules of the app are, so those of a language
// that not everybody downloads have to be there before the app begins (i18n/zhTW.ts). For anybody else nothing is
// waited for: the page names the app's files itself (dev/bootPreload.ts), and they are on their way already.

import './lib/viewAsBoot'
import { readTexts } from './i18n/zhTW.ts'

void readTexts().then(() => import('./main.tsx'))
