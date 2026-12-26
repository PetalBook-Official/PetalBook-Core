// Apply the saved theme and color palette before first paint (see src/providers/theme.tsx).
// This is a file, not an inline script, so the page's Content-Security-Policy
// can stay at script-src 'self'.
try {
  var t = localStorage.getItem('theme')
  if (t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)) document.documentElement.classList.add('dark')
  // Any name of a palette's form: the bundle knows the list, and takes away one that is none.
  var p = localStorage.getItem('pb.palette')
  if (p && p !== 'default' && /^[a-z-]+$/.test(p)) document.documentElement.setAttribute('data-palette', p)
} catch (e) {}
