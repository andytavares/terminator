/**
 * The typefaces the tokens name, bundled into whatever view imports this module.
 *
 * Every document imports it once from its entry: the core renderer and each
 * extension view, which inherits nothing from the core. The bundler copies the
 * font files next to the view's script, so nothing is fetched (Principle XIII).
 */
import '@fontsource-variable/instrument-sans'
// The width axis as well as weight: code is set narrower than the default width.
import '@fontsource-variable/martian-mono/wdth.css'
import martianMonoLatin from '@fontsource-variable/martian-mono/files/martian-mono-latin-wdth-normal.woff2?url'
import martianMonoLatinExt from '@fontsource-variable/martian-mono/files/martian-mono-latin-ext-wdth-normal.woff2?url'

// The unicode ranges are the ones the package's own wdth.css gives each subset file.
const NARROW_SUBSETS = [
  [
    martianMonoLatin,
    'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  ],
  [
    martianMonoLatinExt,
    'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF',
  ],
] as const

// No rule sets font-stretch, so the face declares one width and the browser clamps to it.
// Declared here, not in tokens.css: that file is injected as text, where a package URL means nothing.
// Latin-ext too: a letter such as ā from the wide face would overflow its terminal cell.
for (const [file, unicodeRange] of NARROW_SUBSETS) {
  document.fonts.add(
    new FontFace('Martian Mono Narrow', `url(${file}) format('woff2')`, {
      weight: '100 800',
      stretch: '75%',
      display: 'swap',
      unicodeRange,
    })
  )
}
