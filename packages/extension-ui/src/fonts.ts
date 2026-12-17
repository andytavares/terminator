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
