import React, { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { IconButton } from './IconButton'
import './extension-ui.css'

export interface CodeBlockProps {
  code: string
  /** The fence's language, e.g. `ts`; empty or unknown draws the code unhighlighted. */
  language: string
}

type Highlighter = typeof import('highlight.js/lib/common').default
type Highlighted = { code: string; language: string; html: string | undefined }

// Loaded on the first block, into its own chunk. The common set plus Dockerfile, the
// same languages as git integration's highlighter.
let highlighterLoading: Promise<Highlighter> | undefined
function loadHighlighter(): Promise<Highlighter> {
  highlighterLoading ??= Promise.all([
    import('highlight.js/lib/common'),
    import('highlight.js/lib/languages/dockerfile'),
  ]).then(([common, dockerfile]) => {
    common.default.registerLanguage('dockerfile', dockerfile.default)
    common.default.registerAliases('htm', { languageName: 'xml' })
    return common.default
  })
  return highlighterLoading
}

async function highlightFence(code: string, language: string): Promise<Highlighted> {
  const hljs = await loadHighlighter()
  const known = language !== '' && hljs.getLanguage(language) !== undefined
  return { code, language, html: known ? hljs.highlight(code, { language }).value : undefined }
}

const HIGHLIGHT_AFTER_MS = 250
const COPIED_FOR_MS = 1500

/** The highlighted HTML for exactly this code, once it has held still; until then undefined. */
function useHighlightedHtml(code: string, language: string): string | undefined {
  const [highlighted, setHighlighted] = useState<Highlighted>()
  useEffect(() => {
    let current = true
    // A streaming reply changes the fence on every chunk: highlight once it holds still.
    const timer = setTimeout(() => {
      void highlightFence(code, language).then((next) => current && setHighlighted(next))
    }, HIGHLIGHT_AFTER_MS)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [code, language])
  const matches = highlighted?.code === code && highlighted.language === language
  return matches ? highlighted.html : undefined
}

/** A fenced code block: highlighted by highlight.js, with a button that copies the code. */
export function CodeBlock({ code, language }: CodeBlockProps): React.JSX.Element {
  const html = useHighlightedHtml(code, language)
  const [copied, setCopied] = useState(false)
  const copyCode = (): void => {
    navigator.clipboard.writeText(code).then(
      () => {
        setCopied(true)
        setTimeout(() => setCopied(false), COPIED_FOR_MS)
      },
      () => undefined
    )
  }
  const className = `hljs language-${language}`
  return (
    <span className="tmui-code-block">
      {html === undefined ? (
        <code className={className}>{code}</code>
      ) : (
        // highlight.js escapes the code it is given, so its output holds only its own spans.
        <code className={className} dangerouslySetInnerHTML={{ __html: html }} />
      )}
      <IconButton
        className="tmui-code-block__copy"
        icon={copied ? Check : Copy}
        label={copied ? 'Copied' : 'Copy code'}
        size="sm"
        onClick={copyCode}
      />
    </span>
  )
}
