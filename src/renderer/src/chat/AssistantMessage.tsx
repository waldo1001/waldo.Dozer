import { memo } from 'react'
import { Markdown } from './Markdown'
import { StreamingContext } from './runScript'
import { itemsEqual } from './model'
import type { ChatItem } from './model'
import { ThinkingBlock } from './ThinkingBlock'
import { ToolCard } from './ToolCard'

type AssistantItem = Extract<ChatItem, { kind: 'assistant' }>

interface Props {
  item: AssistantItem
  /** True while the session can still produce output; tool cards without a result show "running" only then. */
  live: boolean
}

function AssistantMessageImpl({ item, live }: Props): React.JSX.Element {
  return (
    <StreamingContext.Provider value={item.streaming}>
      <div className={`assistant${item.streaming ? ' streaming' : ''}`}>
        {item.blocks.map((block, index) => {
          if (block.type === 'text') return <Markdown key={index} text={block.text} />
          if (block.type === 'thinking') return <ThinkingBlock key={index} text={block.text} streaming={item.streaming} />
          return (
            <ToolCard key={block.id} block={block} live={live}>
              {block.children.length > 0 && (
                <div className="subagent">
                  <div className="tool-label">Subagent activity</div>
                  {block.children.map((child, childIndex) =>
                    child.kind === 'assistant' ? <AssistantMessage key={child.messageId + ':' + childIndex} item={child} live={live} /> : null
                  )}
                </div>
              )}
            </ToolCard>
          )
        })}
      </div>
    </StreamingContext.Provider>
  )
}

/**
 * The reducer builds fresh objects on every event, so identity never matches; compare by content instead.
 * A finished message is skipped while a later one streams, and Markdown is memoized on its text as well.
 */
export const AssistantMessage = memo(AssistantMessageImpl, (a, b) => a.live === b.live && itemsEqual(a.item, b.item))
