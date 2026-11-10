import hljs from 'highlight.js/lib/common'
import type { DiffFile } from '../../../shared/contracts'
import { pairRows, parsePatch, type DiffLine } from './parsePatch'

const escapeHtml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** The highlight.js language of a path's extension, or null (plain text). */
export function languageOf(path: string): string | null {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : name.toLowerCase()
  return extension !== '' && hljs.getLanguage(extension) ? extension : null
}

/** highlight.js escapes the text itself, so this HTML holds no raw file content. */
function highlight(text: string, language: string | null): string {
  if (language === null || text === '') return escapeHtml(text)
  try {
    return hljs.highlight(text, { language, ignoreIllegals: true }).value
  } catch {
    return escapeHtml(text)
  }
}

function Code(props: { line: DiffLine; language: string | null }): React.JSX.Element {
  return <td className="df-text" dangerouslySetInnerHTML={{ __html: highlight(props.line.text, props.language) }} />
}

function Unified(props: { lines: DiffLine[]; language: string | null }): React.JSX.Element {
  return (
    <table className="df-table df-unified">
      <tbody>
        {props.lines.map((line, i) =>
          line.kind === 'hunk' ? (
            <tr key={i} className="df-hunk">
              <td colSpan={3}>{line.text}</td>
            </tr>
          ) : (
            <tr key={i} className={line.kind === 'add' ? 'df-add' : line.kind === 'del' ? 'df-del' : 'df-ctx'}>
              <td className="df-no">{line.old ?? ''}</td>
              <td className="df-no">{line.new ?? ''}</td>
              <Code line={line} language={props.language} />
            </tr>
          )
        )}
      </tbody>
    </table>
  )
}

function Side(props: { line: DiffLine | null; side: 'old' | 'new'; language: string | null }): React.JSX.Element {
  const { line, language } = props
  if (line === null) {
    return (
      <>
        <td className="df-no df-empty" />
        <td className="df-text df-empty" />
      </>
    )
  }
  const cls = line.kind === 'add' ? 'df-add' : line.kind === 'del' ? 'df-del' : 'df-ctx'
  return (
    <>
      <td className={`df-no ${cls}`}>{props.side === 'new' ? line.new : line.old}</td>
      <td className={`df-text ${cls}`} dangerouslySetInnerHTML={{ __html: highlight(line.text, language) }} />
    </>
  )
}

function Split(props: { lines: DiffLine[]; language: string | null }): React.JSX.Element {
  return (
    <table className="df-table df-split">
      <tbody>
        {pairRows(props.lines).map(([left, right], i) =>
          left !== null && left.kind === 'hunk' ? (
            <tr key={i} className="df-hunk">
              <td colSpan={4}>{left.text}</td>
            </tr>
          ) : (
            <tr key={i}>
              <Side line={left} side="old" language={props.language} />
              <Side line={right} side="new" language={props.language} />
            </tr>
          )
        )}
      </tbody>
    </table>
  )
}

/** The right pane of the Changes window: one file's patch, highlighted, unified or side by side (B15). */
export function DiffBody(props: { file: DiffFile; layout: 'unified' | 'split' }): React.JSX.Element {
  const { file, layout } = props
  if (file.binary) return <div className="df-message">Binary file changed</div>
  if (file.tooLarge !== null) return <div className="df-message">Diff too large ({file.tooLarge} lines)</div>
  const lines = parsePatch(file.patch)
  if (lines.length === 0) return <div className="df-message">No textual changes</div>
  const language = languageOf(file.path)
  return layout === 'split' ? <Split lines={lines} language={language} /> : <Unified lines={lines} language={language} />
}
