// Made when the app is built (dev/findTexts).
declare module 'virtual:find-texts/*' {
  const texts: import('./components/find/texts.source').FindTexts
  export default texts
}
