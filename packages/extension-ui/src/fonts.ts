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

// A face fixed at width 75, because xterm's WebGL renderer draws with a canvas font string
// built from the family alone, so a CSS font-stretch rule never reaches the terminal.
// Declared here, not in tokens.css: that file is injected as text, where a package URL means nothing.
// Latin-ext too: a letter such as ā from the wide face would overflow its terminal cell. The
// browser takes each glyph from whichever file has it.
for (const file of [martianMonoLatin, martianMonoLatinExt]) {
  document.fonts.add(
    new FontFace('Martian Mono Narrow', `url(${file}) format('woff2')`, {
      weight: '100 800',
      stretch: '75%',
      display: 'swap',
    })
  )
}
