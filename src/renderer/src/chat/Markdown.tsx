import { memo, useContext, useState } from 'react'
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown'
import type { Components, Options } from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import remarkGfm from 'remark-gfm'
import { parsePathRef, resolveDocLink } from '../../../shared/chatPaths'
import { isExternalHref } from '../../../shared/externalUrl'
import { commandText, hasBlockedChars, isRunnableLang, runPlatform } from '../../../shared/runnable'
import { parseSessionRef } from '../../../shared/sessionLinks'
import { remarkSessionLinks } from '../sessionLinks/remarkSessionLinks'
import { OpenSessionLinkContext, openSessionRef, sessionLinkAnchor, sessionLinkTitle } from '../sessionLinks/openSessionLink'
import { CodeCopyButton, CodeCopyContext } from './CodeCopyButton'
import { copyTextOf } from './copyBlock'
import { DocLinkContext, pathRefOfHref } from './docLink'
import { linkToCopy, useLinkMenu } from './LinkMenu'
import { OpenPathContext } from './openPath'
import { codeBlockOf, RunScriptContext, StreamingContext } from './runScript'

/**
 * Model output is untrusted, and the renderer's CSP is strict, so this is deliberately narrow:
 * - no `rehype-raw`: HTML in the markdown is shown as text, never parsed into elements;
 * - react-markdown's default `urlTransform` drops `javascript:` and similar URLs;
 * - highlighting only adds `hljs-*` classes (styles live in chat.css), never inline styles or scripts;
 * - images are not fetched (the app makes no network calls of its own, and CSP would block them);
 * - a Run button (slice 24b, decision 96) appears only on shell blocks of a live session; a click sends the visible block text to
 *   that session's terminal, never on render, never while the message streams;
 * - a Copy button (slice 36) appears on every non-empty code block and writes to the clipboard only on a click, never on render (not in the Files tab preview, which turns `CodeCopyContext` off);
 * - links never navigate the app window: http(s) links carry target="_blank", which the main process turns into
 *   shell.openExternal (setWindowOpenHandler); any other link kind is inert (a click is swallowed);
 * - a right-click on an http(s) or session link offers Copy link (slice 192); it writes to the clipboard only on a click, never on render;
 * - a session link `dozer://session/<id>` (slice 48b), with `@<computer>` for one of another computer (slice 258h), survives `urlTransform` and is clickable only where `OpenSessionLinkContext` is set; it only selects a session.
 */
/** A fenced block: a Copy button on every non-empty block, plus a Run button on shell blocks of a live session. */
function CodeBlock({ node, children }: { node: unknown; children: React.ReactNode }): React.JSX.Element {
  const run = useContext(RunScriptContext)
  const streaming = useContext(StreamingContext)
  const copyOn = useContext(CodeCopyContext)
  const [inFlight, setInFlight] = useState(false)
  const block = copyOn ? codeBlockOf(node) : null
  const copyText = block ? copyTextOf(block.text) : ''
  if (!block || copyText.length === 0) return <pre>{children}</pre>
  const command = run && isRunnableLang(block.lang, runPlatform()) ? commandText(block.lang, block.text) : ''
  const blocked = hasBlockedChars(command)
  const title = streaming ? 'Wait until the message is complete' : blocked ? 'Contains control or invisible characters' : "Run in this session's terminal"
  return (
    <div className="md-code">
      <pre>{children}</pre>
      <div className="md-actions">
        <CodeCopyButton text={copyText} />
        {run && command.length > 0 && (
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
        )}
      </div>
    </div>
  )
}

/** Slice 17b: inline code that is a path (and only a live session sets the context) opens in the Files tab. Fenced blocks never do. */
function MdCode({ className, children, ...rest }: React.ComponentProps<'code'> & { node?: unknown }): React.JSX.Element {
  const openPath = useContext(OpenPathContext)
  const openSession = useContext(OpenSessionLinkContext)
  const { node: _node, ...props } = rest
  const text = typeof children === 'string' ? children : null
  const session = openSession && !className && text !== null ? parseSessionRef(text) : null
  const { onContextMenu, menu } = useLinkMenu(session !== null && text !== null ? text : null)
  if (openSession && session !== null) {
    const open = (): void => openSessionRef(openSession, session.id, session.computer)
    return (
      <>
        <code
          className="md-path"
          role="button"
          tabIndex={0}
          title={sessionLinkTitle(session.computer)}
          onClick={open}
          onContextMenu={onContextMenu}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            open()
          }}
        >
          {children}
        </code>
        {menu}
      </>
    )
  }
  const ref = openPath && !className && text !== null && !text.includes('\n') ? parsePathRef(text) : null
  if (!openPath || !ref) return <code className={className} {...props}>{children}</code>
  const open = (): void => openPath(ref)
  return (
    <code
      className="md-path"
      role="button"
      tabIndex={0}
      onClick={open}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        open()
      }}
    >
      {children}
    </code>
  )
}

/** A link: http(s) leaves through the system browser; a path-like relative target opens in the Files tab when the context is set; the rest is inert. */
function MdLink({ href, children }: { href?: string; children?: React.ReactNode }): React.JSX.Element {
  const openPath = useContext(OpenPathContext)
  const openSession = useContext(OpenSessionLinkContext)
  const docLink = useContext(DocLinkContext)
  const session = openSession && href ? parseSessionRef(href) : null
  const { onContextMenu, menu } = useLinkMenu(linkToCopy(href))
  if (openSession && session !== null) {
    return (
      <>
        {sessionLinkAnchor(openSession, session.id, children, onContextMenu, session.computer)}
        {menu}
      </>
    )
  }
  if (isExternalHref(href)) {
    return (
      <>
        <a href={href} target="_blank" rel="noreferrer noopener" title={href} onContextMenu={onContextMenu}>
          {children}
        </a>
        {menu}
      </>
    )
  }
  const docRef = docLink && href ? resolveDocLink(href, docLink.fileDir) : null
  const ref = docRef ?? (openPath && href ? pathRefOfHref(href) : null)
  const open = docRef && docLink ? docLink.open : openPath
  if (open && ref) {
    return (
      <a
        href={href}
        className="md-path"
        rel="noreferrer noopener"
        title={href}
        onClick={(event) => {
          event.preventDefault()
          open(ref)
        }}
      >
        {children}
      </a>
    )
  }
  return (
    <>
      <a href={href} className="md-inert" rel="noreferrer noopener" title={href} onClick={(event) => event.preventDefault()} onContextMenu={onContextMenu}>
        {children}
      </a>
      {menu}
    </>
  )
}

const components: Components = {
  pre({ node, children }) {
    return <CodeBlock node={node}>{children}</CodeBlock>
  },
  a({ node: _node, href, children }) {
    return <MdLink href={href}>{children}</MdLink>
  },
  code(props) {
    return <MdCode {...props} />
  },
  img({ node: _node, alt }) {
    return <span className="md-image">{alt ? `[image: ${alt}]` : '[image]'}</span>
  }
}

const remarkPlugins: Options['remarkPlugins'] = [remarkGfm, remarkSessionLinks]
/** Every URL is treated as before, except a session link and a `file://` link (slice 91b), which the default would drop: both stay clickable only where their context is set, and an anchor never navigates. */
const urlTransform: Options['urlTransform'] = (url) => (parseSessionRef(url) || /^file:\/\//i.test(url) ? url : defaultUrlTransform(url))
const rehypePlugins: Options['rehypePlugins'] = [[rehypeHighlight, { detect: false, ignoreMissing: true }]]

function MarkdownImpl({ text }: { text: string }): React.JSX.Element {
  return (
    <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={components} urlTransform={urlTransform}>
      {text}
    </ReactMarkdown>
  )
}

/** Memoized on the text: finished messages are not re-parsed while another message streams. */
export const Markdown = memo(MarkdownImpl)
