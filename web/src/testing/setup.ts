// Runs in every test file (vite.config.ts, test.setupFiles).

import { afterAll } from 'vitest'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { destroyEditors } from './editors'

// A dialog closed by unmounting leaves a copy for its exit animation; tests would find it with their queries.
exitGhostSwitch.off = true

afterAll(destroyEditors)
