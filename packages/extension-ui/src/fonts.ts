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

// Fixed at width 75 because xterm's WebGL canvas font names only the family, so CSS font-stretch
// never reaches the terminal. Not in tokens.css, which is injected as text without package URLs.
// Latin-ext too: a wide ā would overflow its terminal cell.
for (const file of [martianMonoLatin, martianMonoLatinExt]) {
  document.fonts.add(
    new FontFace('Martian Mono Narrow', `url(${file}) format('woff2')`, {
      weight: '100 800',
      stretch: '75%',
      display: 'swap',
    })
  )
}
