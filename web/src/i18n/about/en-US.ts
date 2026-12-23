import type { AboutMessages } from '../aboutTypes.ts'

export const aboutEn: AboutMessages = {
  version: (v) => `Version ${v}`,
  withBuild: (v, build) => `${v} (build ${build})`,
  buildAside: (b) => ` (${b})`,
  testBuild: 'Test build',
  developmentBuild: 'Development build',
  app: 'App version',
  appNote: 'The app installed on this device.',
  web: 'Interface version',
  webNote: 'The pages and controls on screen.',
  server: 'Server version',
  serverNote: 'The service that stores the spaces.',
  system: 'System',
  window: 'Window size',
  unknownSystem: 'Other',
  copy: 'Copy version details',
  copyNote: 'For reporting a fault: versions, system and window size only.',
  copied: 'Version details copied',
  copyFailed: 'The version details could not be copied.',
}
