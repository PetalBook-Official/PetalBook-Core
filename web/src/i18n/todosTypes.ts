// The shape of the words of the to-dos (see todos/): the Chinese ones with their literals widened, so the English file
// must have exactly the same keys.

import type { todosZhCN } from './todos/zh-CN.ts'
import type { Widen } from './types.ts'

export type TodosMessages = Widen<typeof todosZhCN>
