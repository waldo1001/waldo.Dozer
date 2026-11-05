import { memo, useContext, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import type { Components, Options } from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import remarkGfm from 'remark-gfm'
import { isExternalHref } from '../../../shared/externalUrl'
import { commandText, hasBlockedChars, isRunnableLang } from '../../../shared/runnable'
import { codeBlockOf, RunScriptContext, StreamingContext } from './runScript'

/**
 * Model output is untrusted, and the renderer's CSP is strict, so this is deliberately narrow:
 * - no `rehype-raw`: HTML in the markdown is shown as text, never parsed into elements;
 * - react-markdown's default `urlTransform` drops `javascript:` and similar URLs;
 * - highlighting only adds `hljs-*` classes (styles live in chat.css), never inline styles or scripts;
 * - images are not fetched (the app makes no network calls of its own, and CSP would block them);
 * - a Run button (slice 24b, decision 96) appears only on shell blocks of a live session; a click sends the visible block text to
 *   that session's terminal, never on render, never while the message streams;
 * - links never navigate the app window: http(s) links carry target="_blank", which the main process turns into
 *   shell.openExternal (setWindowOpenHandler); any other link kind is inert (a click is swallowed).
 */
/** A fenced block with a Run button (the context is set by `ChatPane` only for live sessions). */
function RunnablePre({ node, children }: { node: unknown; children: React.ReactNode }): React.JSX.Element {
  const run = useContext(RunScriptContext)
  const streaming = useContext(StreamingContext)
  const [inFlight, setInFlight] = useState(false)
  const block = run ? codeBlockOf(node) : null
  const command = block && isRunnableLang(block.lang) ? commandText(block.lang, block.text) : ''
  if (!run || !block || command.length === 0) return <pre>{children}</pre>
  const blocked = hasBlockedChars(command)
  const title = streaming ? 'Wait until the message is complete' : blocked ? 'Contains control or invisible characters' : "Run in this session's terminal"
  return (
    <div className="md-code">
      <pre>{children}</pre>
      <button
        className="md-run"
        title={title}
        disabled={streaming || inFlight || blocked}
        onClick={() => {
          setInFlight(true)
          void run(command)
            .catch(() => undefined)
            .finally(() => setInFlight(false))
        }}
      >
        Run
      </button>
    </div>
  )
}

const components: Components = {
  pre({ node, children }) {
    return <RunnablePre node={node}>{children}</RunnablePre>
  },
  a({ node: _node, href, children }) {
    if (isExternalHref(href)) {
      return (
        <a href={href} target="_blank" rel="noreferrer noopener" title={href}>
          {children}
        </a>
      )
    }
    return (
      <a href={href} rel="noreferrer noopener" title={href} onClick={(event) => event.preventDefault()}>
        {children}
      </a>
    )
  },
  img({ node: _node, alt }) {
    return <span className="md-image">{alt ? `[image: ${alt}]` : '[image]'}</span>
  }
}

const remarkPlugins: Options['remarkPlugins'] = [remarkGfm]
const rehypePlugins: Options['rehypePlugins'] = [[rehypeHighlight, { detect: false, ignoreMissing: true }]]

function MarkdownImpl({ text }: { text: string }): React.JSX.Element {
  return (
    <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={components}>
      {text}
    </ReactMarkdown>
  )
}

/** Memoized on the text: finished messages are not re-parsed while another message streams. */
export const Markdown = memo(MarkdownImpl)
