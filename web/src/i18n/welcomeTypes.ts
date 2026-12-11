// The shape of the words of the administration's Welcome pages (see welcome/): the Chinese ones with their literals
// widened, so the English file must have exactly the same keys.

import type { welcomeZhCN } from './welcome/zh-CN.ts'
import type { Widen } from './types.ts'

export type WelcomeMessages = Widen<typeof welcomeZhCN>
