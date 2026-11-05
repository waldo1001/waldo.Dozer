import { memo } from 'react'
import ReactMarkdown from 'react-markdown'
import type { Components, Options } from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import remarkGfm from 'remark-gfm'
import { isExternalHref } from '../../../shared/externalUrl'

/**
 * Model output is untrusted, and the renderer's CSP is strict, so this is deliberately narrow:
 * - no `rehype-raw`: HTML in the markdown is shown as text, never parsed into elements;
 * - react-markdown's default `urlTransform` drops `javascript:` and similar URLs;
 * - highlighting only adds `hljs-*` classes (styles live in chat.css), never inline styles or scripts;
 * - images are not fetched (the app makes no network calls of its own, and CSP would block them);
 * - links never navigate the app window: http(s) links carry target="_blank", which the main process turns into
 *   shell.openExternal (setWindowOpenHandler); any other link kind is inert (a click is swallowed).
 */
const components: Components = {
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
