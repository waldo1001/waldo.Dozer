import { useEffect, useRef } from 'react'
import type { CommandList, CommandRow } from '../../../shared/contracts'
import type { CommandGroup } from '../../../shared/slashCommands'

interface Props {
  list: CommandList
  groups: CommandGroup[]
  highlight: number
  onHighlight(index: number): void
  onPick(row: CommandRow): void
  /** Slice 73b: what a row's name starts with; a Codex session invokes a skill with `$` (default `/`). */
  sigil?: string
}

/** Slice 42 (B16, B17; slice 73b: the sigil and the note of an empty list): the popover above the composer. A row is one line; clicking picks without taking the focus from the field. */
export function SlashMenu({ list, groups, highlight, onHighlight, onPick, sigil = '/' }: Props): React.JSX.Element {
  const active = useRef<HTMLDivElement>(null)
  useEffect(() => {
    active.current?.scrollIntoView?.({ block: 'nearest' })
  }, [highlight, groups])

  let index = 0
  return (
    <div className="slash-menu">
      {groups.length === 0 && (
        <div className="slash-menu-note" role="status">
          {list.commands.length === 0 && list.state === 'loading'
            ? 'Loading commands…'
            : list.commands.length === 0 && list.state === 'failed'
              ? 'Commands could not be loaded.'
              : list.commands.length === 0 && list.note
                ? list.note
                : 'No matching commands'}
        </div>
      )}
      <div role="listbox" aria-label="Commands">
        {groups.map((group) => (
          <div key={group.title ?? ''} role="group" aria-label={group.title ?? undefined}>
            {group.title !== null && <div className="slash-group-title">{group.title}</div>}
            {group.rows.map((row) => {
              const own = index++
              return (
                <div
                  key={row.name}
                  ref={own === highlight ? active : undefined}
                  role="option"
                  aria-selected={own === highlight}
                  className={`slash-row${own === highlight ? ' active' : ''}`}
                  title={row.description}
                  onMouseDown={(event) => {
                    event.preventDefault()
                    onPick(row)
                  }}
                  onMouseMove={() => {
                    if (own !== highlight) onHighlight(own)
                  }}
                >
                  <b className="slash-name">{`${sigil}${row.name}`}</b>
                  {row.argumentHint !== '' && <span className="slash-hint">{row.argumentHint}</span>}
                  <span className="slash-desc">{row.description}</span>
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
