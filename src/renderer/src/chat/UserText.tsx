import { Fragment, useMemo } from 'react'
import { inlineCodeText, userSegments } from './backticks'
import { Markdown } from './Markdown'
import { OpenPathContext } from './openPath'
import { RunScriptContext } from './runScript'

/**
 * Slice 43a (decisions 295-312): the user's own message with its backticks formatted. Only backticks mean anything (P5): inline code
 * becomes `<code>`, a fenced block goes through `Markdown` (colours, Copy; HTML stays inert), everything else is literal text.
 * A block never gets Run (P6) and inline code never a path click (P11): both contexts are null around it.
 */
export function UserText({ text }: { text: string }): React.JSX.Element {
  const segments = useMemo(() => userSegments(text), [text])
  return (
    <div className="user-text">
      {segments.map((segment, index) =>
        segment.kind === 'text' ? (
          <Fragment key={index}>
            {segment.spans.map((span, i) => (span.kind === 'text' ? span.text : <code key={i}>{inlineCodeText(span.raw)}</code>))}
          </Fragment>
        ) : (
          <div key={index} className="user-code">
            <RunScriptContext.Provider value={null}>
              <OpenPathContext.Provider value={null}>
                <Markdown text={segment.raw} />
              </OpenPathContext.Provider>
            </RunScriptContext.Provider>
          </div>
        )
      )}
    </div>
  )
}
